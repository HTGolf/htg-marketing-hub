import { METRICS_TIME_ZONE } from "./range";
import {
  SHOPIFY_API_VERSION,
  abandonedSearch,
  buildShopDays,
  readShopifyConfig,
  salesQuery,
  sessionsQuery,
  shopifyErrorMessage,
  tableRows,
  type CheckoutNode,
  type ShopifyAuth,
  type ShopifyqlTable,
} from "./shopify-parse";
import { SourceError } from "./source-error";
import type { ConnectionStatus, DateRange, ShopifyMetrics, SourceResult } from "./types";

const TIMEOUT_MS = 10_000;
/** 4 pages of 250: enough for a small store's abandoned checkouts over 180 days. */
const MAX_CHECKOUT_PAGES = 4;


async function timedFetch(url: string, init: RequestInit, onError: (kind: "timeout" | "network") => string) {
  try {
    return await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new SourceError(onError(timeout ? "timeout" : "network"));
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
  if (!res.ok) throw new SourceError(shopifyErrorMessage("token", res.status));
  const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!body?.access_token) throw new SourceError(shopifyErrorMessage("token"));
  tokenCache.set(key, { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
}

async function graphql<T>(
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
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
    },
    (k) => shopifyErrorMessage(k),
  );
  if (res.status === 401 && auth.kind === "client") tokenCache.clear();
  if (!res.ok) throw new SourceError(shopifyErrorMessage("http", res.status));
  const body = (await res.json().catch(() => null)) as { data?: T; errors?: { message?: string; extensions?: { code?: string } }[] } | null;
  if (!body) throw new SourceError(shopifyErrorMessage("http", res.status));
  if (body.errors?.length) {
    const denied = body.errors.some((e) => e.extensions?.code === "ACCESS_DENIED" || /access denied/i.test(e.message ?? ""));
    if (!body.data || denied) {
      console.error(`[metrics] shopify graphql errors: ${body.errors.map((e) => e.extensions?.code ?? "unknown").join(",")}`);
      throw new SourceError(denied ? shopifyErrorMessage("http", 403) : shopifyErrorMessage("graphql"));
    }
  }
  return body.data as T;
}

const REPORTS = /* GraphQL */ `
  query HubReports($sales: String!, $sessions: String!) {
    shop { currencyCode }
    sales: shopifyqlQuery(query: $sales) { tableData { columns { name dataType } rows } parseErrors }
    sessions: shopifyqlQuery(query: $sessions) { tableData { columns { name dataType } rows } parseErrors }
  }
`;

const CHECKOUTS = /* GraphQL */ `
  query HubAbandoned($query: String!, $after: String) {
    abandonedCheckouts(first: 250, query: $query, after: $after) {
      nodes { createdAt completedAt totalPriceSet { shopMoney { amount currencyCode } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

interface ReportResult {
  tableData: ShopifyqlTable | null;
  parseErrors: string[] | null;
}

/** Fetches and builds the Shopify numbers. Throws SourceError with a safe message on failure. */
export async function fetchShopifyMetrics(range: DateRange): Promise<ShopifyMetrics> {
  const cfg = readShopifyConfig();
  if (!cfg.ok) throw new SourceError("Shopify isn't connected.");
  const { baseUrl, auth } = cfg;

  const reports = await graphql<{ shop?: { currencyCode?: string }; sales?: ReportResult; sessions?: ReportResult }>(
    baseUrl,
    auth,
    REPORTS,
    { sales: salesQuery(range), sessions: sessionsQuery(range) },
  );
  if (!reports.sales?.tableData || reports.sales.parseErrors?.length) {
    if (reports.sales?.parseErrors?.length) console.error("[metrics] shopify sales report parse errors");
    throw new SourceError(shopifyErrorMessage("graphql"));
  }
  const sessionsOk = Boolean(reports.sessions?.tableData) && !reports.sessions?.parseErrors?.length;
  if (!sessionsOk) console.error("[metrics] shopify sessions report unavailable");

  const checkouts: CheckoutNode[] = [];
  let after: string | null = null;
  let capped = false;
  for (let page = 0; page < MAX_CHECKOUT_PAGES; page++) {
    const data: {
      abandonedCheckouts?: { nodes: CheckoutNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
    } = await graphql(baseUrl, auth, CHECKOUTS, { query: abandonedSearch(range), after });
    const conn = data.abandonedCheckouts;
    if (!conn) break;
    checkouts.push(...conn.nodes);
    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
    if (page === MAX_CHECKOUT_PAGES - 1) capped = true;
  }

  const { current, previous } = buildShopDays(
    range,
    tableRows(reports.sales.tableData),
    sessionsOk ? tableRows(reports.sessions!.tableData) : null,
    checkouts,
    METRICS_TIME_ZONE,
  );
  return {
    currency: reports.shop?.currencyCode || "USD",
    current,
    previous,
    sessionsAvailable: sessionsOk,
    abandonedCapped: capped,
  };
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
    return { status: "error", message: e instanceof SourceError ? e.message : "Shopify numbers are unavailable right now." };
  }
}

/** Settings page check: a tiny query that proves the credentials work. */
export async function checkShopify(): Promise<ConnectionStatus> {
  const cfg = readShopifyConfig();
  if (!cfg.ok) return { source: "shopify", status: "not_connected", missing: cfg.missing };
  const auth = cfg.auth.kind === "client" ? "Dev Dashboard app (client ID and secret)" : "Admin API token";
  try {
    const data = await graphql<{ shop?: { name?: string } }>(cfg.baseUrl, cfg.auth, "query HubShop { shop { name } }", {});
    return { source: "shopify", status: "connected", detail: data.shop?.name ?? cfg.domain, auth };
  } catch (e) {
    return {
      source: "shopify",
      status: "error",
      auth,
      message: e instanceof SourceError ? e.message : "Shopify didn't answer.",
    };
  }
}
