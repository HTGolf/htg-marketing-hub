import { z } from "zod";
import { METRICS_TIME_ZONE, fetchWindows, metricsToday, resolveRange } from "./range";
import {
  SHOPIFY_API_VERSION,
  abandonedSearch,
  buildShopDays,
  readShopifyConfig,
  salesQuery,
  sessionsQuery,
  shopifyErrorMessage,
  shopifyPermissionMessage,
  shopifyPermissionShort,
  shopifyTokenErrorMessage,
  type ShopifyCapability,
  tableRows,
  type CheckoutNode,
  type DateWindow,
  type ShopifyAuth,
  type ShopifyqlTable,
} from "./shopify-parse";
import { SourceError } from "./source-error";
import type { ConnectionStatus, DateRange, ShopifyMetrics, SourceResult } from "./types";

const TIMEOUT_MS = 10_000;
/** Keep the same 2,000 checkout window, in smaller date-sorted pages. */
const CHECKOUT_PAGE_SIZE = 50;
const MAX_CHECKOUT_PAGES = 2000 / CHECKOUT_PAGE_SIZE;

class IncompleteResponse extends SourceError {}

async function timedFetch(url: string, init: RequestInit, onError: (kind: "timeout" | "network") => string) {
  try {
    return await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new IncompleteResponse(onError(timeout ? "timeout" : "network"));
  }
}

/** Shopify answered but refused the query for lack of a scope or of protected customer data access. */
export class ShopifyAccessDenied extends SourceError {
  constructor() {
    super(shopifyErrorMessage("http", 403));
  }
}

// Client-credentials tokens last 24 hours; keep one per store and refresh a minute early.
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

async function accessToken(baseUrl: string, auth: ShopifyAuth): Promise<string> {
  if (auth.kind === "token") return auth.token;
  const key = `${baseUrl}|${auth.clientId}`;
  const hit = tokenCache.get(key);
  if (hit && hit.expiresAt > Date.now() + 60_000) return hit.token;
  const res = await timedFetch(
    `${baseUrl}/admin/oauth/access_token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: auth.clientId,
        client_secret: auth.clientSecret,
      }).toString(),
    },
    (k) => shopifyErrorMessage(k),
  );
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new SourceError(shopifyTokenErrorMessage(res.status, errBody));
  }
  const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!body?.access_token) throw new SourceError(shopifyErrorMessage("token"));
  tokenCache.set(key, { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

export async function graphql<T>(
  baseUrl: string,
  auth: ShopifyAuth,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const token = await accessToken(baseUrl, auth);
  const res = await timedFetch(
    `${baseUrl}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
    },
    (k) => shopifyErrorMessage(k),
  );
  if (res.status === 401 && auth.kind === "client") tokenCache.clear();
  if (res.status === 403) throw new ShopifyAccessDenied();
  if (res.status >= 500) throw new IncompleteResponse(shopifyErrorMessage("http", res.status));
  if (!res.ok) throw new SourceError(shopifyErrorMessage("http", res.status));
  const body = (await res.json().catch(() => null)) as {
    data?: T;
    errors?: { message?: string; extensions?: { code?: string } }[];
  } | null;
  if (!body || typeof body !== "object" || (body.errors != null && !Array.isArray(body.errors))) {
    throw new IncompleteResponse("Shopify returned an unreadable response. Please retry.");
  }
  if (body.errors?.length) {
    const denied = body.errors.some(
      (e) => e?.extensions?.code === "ACCESS_DENIED" || /access denied/i.test(e?.message ?? ""),
    );
    if (!body.data || denied) {
      console.error(
        `[metrics] shopify graphql errors: ${body.errors.map((e) => e?.extensions?.code ?? "unknown").join(",")}`,
      );
      throw denied ? new ShopifyAccessDenied() : new SourceError(shopifyErrorMessage("graphql"));
    }
  }
  if (!body.data) throw new IncompleteResponse("Shopify returned no data. Please retry.");
  return body.data as T;
}

const REPORTS = /* GraphQL */ `
  query HubReports($sales: String!, $sessions: String!) {
    shop {
      currencyCode
    }
    sales: shopifyqlQuery(query: $sales) {
      tableData {
        columns {
          name
          dataType
        }
        rows
      }
      parseErrors
    }
    sessions: shopifyqlQuery(query: $sessions) {
      tableData {
        columns {
          name
          dataType
        }
        rows
      }
      parseErrors
    }
  }
`;

const CHECKOUTS = /* GraphQL */ `
  query HubAbandoned($query: String!, $after: String, $first: Int!) {
    abandonedCheckouts(first: $first, sortKey: CREATED_AT, query: $query, after: $after) {
      nodes {
        createdAt
        completedAt
        totalPriceSet {
          shopMoney {
            amount
            currencyCode
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

const SCOPES = /* GraphQL */ `
  query HubScopes {
    currentAppInstallation {
      accessScopes {
        handle
      }
    }
  }
`;

/** The app's granted scope handles, or null when they can't be read (never fails the caller). */
export async function grantedScopes(baseUrl: string, auth: ShopifyAuth): Promise<string[] | null> {
  try {
    const data = await graphql<{ currentAppInstallation?: { accessScopes?: { handle?: string }[] } | null }>(
      baseUrl,
      auth,
      SCOPES,
      {},
    );
    const list = data.currentAppInstallation?.accessScopes;
    return Array.isArray(list) ? list.map((s) => String(s.handle ?? "")).filter(Boolean) : null;
  } catch {
    return null;
  }
}

class ShopifyPermissionError extends SourceError {
  constructor(
    readonly cap: ShopifyCapability,
    readonly granted: string[] | null,
    authKind: ShopifyAuth["kind"],
  ) {
    super(shopifyPermissionMessage(cap, granted, authKind));
  }
  get short() {
    return shopifyPermissionShort(this.cap, this.granted);
  }
}

/** Runs `fn`; a refusal becomes the specific "what to do" message for that capability. */
async function withPermission<T>(
  baseUrl: string,
  auth: ShopifyAuth,
  cap: ShopifyCapability,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof ShopifyAccessDenied)) throw e;
    const granted = await grantedScopes(baseUrl, auth);
    console.error(`[metrics] shopify refused ${cap}`);
    throw new ShopifyPermissionError(cap, granted, auth.kind);
  }
}

interface ReportResult {
  tableData: ShopifyqlTable | null;
  parseErrors: string[] | null;
}

/** Fetches and builds the Shopify numbers. Throws SourceError with a safe message on failure. */
export async function fetchShopifyMetrics(range: DateRange): Promise<ShopifyMetrics> {
  const cfg = readShopifyConfig();
  if (!cfg.ok) throw new SourceError("Shopify isn't connected.");
  const { baseUrl, auth } = cfg;

  // One request per window: the two periods, or one window when they touch.
  const windows = fetchWindows(range);
  const reads = await withPermission(baseUrl, auth, "reports", () =>
    Promise.all(
      windows.map((w) =>
        graphql<{ shop?: { currencyCode?: string }; sales?: ReportResult; sessions?: ReportResult }>(
          baseUrl,
          auth,
          REPORTS,
          {
            sales: salesQuery(w),
            sessions: sessionsQuery(w),
          },
        ),
      ),
    ),
  );
  if (reads.some((r) => !r.sales?.tableData || r.sales.parseErrors?.length)) {
    if (reads.some((r) => r.sales?.parseErrors?.length)) console.error("[metrics] shopify sales report parse errors");
    throw new SourceError(shopifyErrorMessage("graphql"));
  }
  const sessionsOk = reads.every((r) => Boolean(r.sessions?.tableData) && !r.sessions?.parseErrors?.length);
  if (!sessionsOk) console.error("[metrics] shopify sessions report unavailable");

  // Abandoned checkouts are read separately: if they fail, sales and visitors still show.
  let checkouts: CheckoutNode[] = [];
  let capped = false;
  let abandonedError: ShopifyMetrics["abandonedError"] = null;
  try {
    const parts = await withPermission(baseUrl, auth, "checkouts", () =>
      Promise.all(windows.map((w) => readCheckouts(baseUrl, auth, w))),
    );
    checkouts = parts.flatMap((p) => p.checkouts);
    capped = parts.some((p) => p.capped);
  } catch (e) {
    if (!(e instanceof SourceError)) throw e;
    abandonedError = {
      message: e.message,
      short: e instanceof ShopifyPermissionError ? e.short : "Couldn't be read",
    };
  }

  const { current, previous } = buildShopDays(
    range,
    reads.flatMap((r) => tableRows(r.sales!.tableData)),
    sessionsOk ? reads.flatMap((r) => tableRows(r.sessions!.tableData)) : null,
    checkouts,
    METRICS_TIME_ZONE,
  );
  return {
    currency: reads[0]?.shop?.currencyCode || "USD",
    current,
    previous,
    sessionsAvailable: sessionsOk,
    abandonedCapped: capped,
    abandonedError,
  };
}

const checkoutPage = z.object({
  nodes: z.array(
    z.object({
      createdAt: z.iso.datetime({ offset: true }),
      completedAt: z.iso.datetime({ offset: true }).nullable(),
      totalPriceSet: z.object({
        shopMoney: z.object({
          amount: z
            .string()
            .trim()
            .min(1)
            .refine((v) => Number.isFinite(Number(v))),
          currencyCode: z.string().optional(),
        }),
      }),
    }),
  ),
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
});

// Only retry these read-only pages. Never replay Shopify mutations from the shared GraphQL client.
async function readPage(
  baseUrl: string,
  auth: ShopifyAuth,
  query: string,
  after: string | null,
  retry = false,
): Promise<z.infer<typeof checkoutPage>> {
  try {
    const data = await graphql<{ abandonedCheckouts?: unknown }>(baseUrl, auth, CHECKOUTS, {
      query,
      after,
      first: retry ? CHECKOUT_PAGE_SIZE / 2 : CHECKOUT_PAGE_SIZE,
    });
    const parsed = checkoutPage.safeParse(data.abandonedCheckouts);
    if (parsed.success) {
      const { hasNextPage, endCursor } = parsed.data.pageInfo;
      if (!hasNextPage || (endCursor && endCursor !== after)) return parsed.data;
    }
  } catch (e) {
    if (!(e instanceof IncompleteResponse)) throw e;
  }
  if (retry) throw new SourceError("Shopify didn’t return a complete checkout list. Refresh to try again.");
  return readPage(baseUrl, auth, query, after, true);
}

async function readCheckouts(baseUrl: string, auth: ShopifyAuth, window: DateWindow) {
  const checkouts: CheckoutNode[] = [];
  let after: string | null = null;
  let capped = false;
  for (let page = 0; page < MAX_CHECKOUT_PAGES; page++) {
    const conn = await readPage(baseUrl, auth, abandonedSearch(window), after);
    checkouts.push(...conn.nodes);
    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
    if (page === MAX_CHECKOUT_PAGES - 1) capped = true;
  }
  return { checkouts, capped };
}

export async function shopifyResult(
  range: DateRange,
  load: (r: DateRange) => Promise<{ data: ShopifyMetrics; fetchedAt: string }>,
): Promise<SourceResult<ShopifyMetrics>> {
  const cfg = readShopifyConfig();
  if (!cfg.ok) return { status: "not_connected", missing: cfg.missing };
  try {
    const { data, fetchedAt } = await load(range);
    return { status: "ok", data, fetchedAt };
  } catch (e) {
    return {
      status: "error",
      message: e instanceof SourceError ? e.message : "Shopify numbers are unavailable right now.",
    };
  }
}

const PROBE_REPORTS = /* GraphQL */ `
  query HubProbeReports($sales: String!) {
    sales: shopifyqlQuery(query: $sales) {
      tableData {
        columns {
          name
        }
      }
      parseErrors
    }
  }
`;
const PROBE_CHECKOUTS = /* GraphQL */ `
  query HubProbeCheckouts($query: String!) {
    abandonedCheckouts(first: 1, sortKey: CREATED_AT, query: $query) {
      nodes {
        createdAt
      }
    }
  }
`;

// The Settings check runs the same kinds of queries Home needs, so the two pages never disagree. It is cached
// for a minute per server instance so reloading Settings doesn't hit Shopify every time.
const CHECK_TTL_MS = 60_000;
let checkCache: { key: string; at: number; status: ConnectionStatus } | null = null;

/** Settings page check: the credentials, then a tiny sales report and a tiny abandoned-checkouts read. */
export async function checkShopify(now = Date.now()): Promise<ConnectionStatus> {
  const cfg = readShopifyConfig();
  if (!cfg.ok) return { source: "shopify", status: "not_connected", missing: cfg.missing };
  const key = `${cfg.baseUrl}|${cfg.domain}|${cfg.auth.kind === "client" ? cfg.auth.clientId : "token"}`;
  if (checkCache && checkCache.key === key && now - checkCache.at < CHECK_TTL_MS) return checkCache.status;
  const status = await runShopifyCheck(cfg.baseUrl, cfg.auth, cfg.domain);
  checkCache = { key, at: now, status };
  return status;
}

async function runShopifyCheck(baseUrl: string, auth: ShopifyAuth, domain: string): Promise<ConnectionStatus> {
  const authLabel = auth.kind === "client" ? "Dev Dashboard app (client ID and secret)" : "Admin API token";
  const base = { source: "shopify" as const, auth: authLabel };
  let name: string;
  try {
    const data = await graphql<{ shop?: { name?: string } }>(baseUrl, auth, "query HubShop { shop { name } }", {});
    name = data.shop?.name ?? domain;
  } catch (e) {
    return { ...base, status: "error", message: e instanceof SourceError ? e.message : "Shopify didn't answer." };
  }
  const today = resolveRange("today", metricsToday());
  const probes = await Promise.allSettled([
    withPermission(baseUrl, auth, "reports", async () => {
      const r = await graphql<{ sales?: ReportResult }>(baseUrl, auth, PROBE_REPORTS, {
        sales: salesQuery({ since: today.start, until: today.end }),
      });
      if (!r.sales?.tableData || r.sales.parseErrors?.length) throw new SourceError(shopifyErrorMessage("graphql"));
    }),
    withPermission(baseUrl, auth, "checkouts", () =>
      graphql(baseUrl, auth, PROBE_CHECKOUTS, { query: abandonedSearch({ since: today.start, until: today.end }) }),
    ),
  ]);
  const failures = probes.flatMap((p) => (p.status === "rejected" ? [p.reason] : []));
  if (!failures.length) return { ...base, status: "connected", detail: name };
  const permission = failures.some((f) => f instanceof ShopifyPermissionError);
  const messages = failures.map((f) => (f instanceof SourceError ? f.message : "Shopify didn't answer."));
  return {
    ...base,
    status: "error",
    detail: name,
    problem: permission ? "permission" : undefined,
    message: [...new Set(messages)].join(" "),
  };
}
