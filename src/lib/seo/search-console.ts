/**
 * Google Search Console connector: a service account (GSC_CLIENT_EMAIL + GSC_PRIVATE_KEY) added as a user on
 * the property GSC_SITE_URL reads the Search Analytics API server-side. The hub never scrapes Google results.
 *
 * Per load: sites.get confirms the property is visible to the service account (on a 403, sites.list tells "not
 * added as a user" apart from "wrong property name"), then three Search Analytics queries run side by side:
 * daily totals for both periods, the top queries, the top pages, and query and page pairs (for the keyword
 * opportunities). Caching lives in
 * search-console-load.ts; this file takes an injected fetch so it is unit tested without Google.
 */
import { GSC_ENV, dropToken, getAccessToken, readGscConfig, type AuthDeps, type FetchLike, type GscConfig } from "./gsc-auth";
import {
  GscError,
  mapApiError,
  noAccessProblem,
  notFoundProblem,
  siteHost,
  timeoutProblem,
  unavailableProblem,
  type ApiErrorBody,
  type GscContext,
  type GscProblem,
} from "./gsc-errors";
import {
  GSC_API_BASE,
  GSC_DETAIL_ROWS,
  GSC_TOP_ROWS,
  buildDays,
  dailyRequest,
  parseRows,
  parseSiteEntry,
  pairRequest,
  parseSiteList,
  searchAnalyticsUrl,
  sitesGetUrl,
  sitesListUrl,
  toPairRows,
  toTopRows,
  topRequest,
  type GscDay,
  type GscPairRow,
  type GscRange,
  type GscTopRow,
} from "./gsc-data";

export { GSC_ENV };

const TIMEOUT_MS = 15_000;

/** Which variables are unset. Names only, never values. */
export function searchConsoleEnv(env: Record<string, string | undefined> = process.env): { configured: boolean; missing: string[] } {
  const missing = GSC_ENV.filter((k) => !env[k]?.trim());
  return { configured: missing.length === 0, missing };
}

export interface GscData {
  siteUrl: string;
  permissionLevel: string;
  range: GscRange;
  current: GscDay[];
  previous: GscDay[];
  /** The top GSC_TOP_ROWS queries and pages, as the tables show them. */
  queries: GscTopRow[];
  pages: GscTopRow[];
  /** Further down the lists (up to GSC_DETAIL_ROWS) and query/page pairs: input for the opportunity rules. */
  detail: { queries: GscTopRow[]; pages: GscTopRow[]; pairs: GscPairRow[] };
  /** False when Google has no rows at all for either period (expected before launch). */
  hasData: boolean;
}

export interface GscDeps extends AuthDeps {
  apiBase?: string;
}

/**
 * GSC_API_BASE_URL is for the end-to-end tests only (like SHOPIFY_API_BASE_URL): it points the token request and
 * the API at a local mock (`<base>/token` and `<base>/webmasters/v3`). Never set it in Vercel; unset, the real
 * Google endpoints are used.
 */
export function gscEndpoints(env: Record<string, string | undefined> = process.env): { apiBase?: string; tokenUrl?: string } {
  const base = env.GSC_API_BASE_URL?.trim().replace(/\/+$/, "");
  if (!base) return {};
  // Only a mock on this machine is ever accepted, so a wrong value can never send the Google sign-in elsewhere.
  try {
    const host = new URL(base).hostname;
    if (host !== "127.0.0.1" && host !== "localhost" && host !== "[::1]") return {};
  } catch {
    return {};
  }
  return { apiBase: `${base}/webmasters/v3`, tokenUrl: `${base}/token` };
}

interface CallResult {
  status: number;
  body: unknown;
}

/** One authorised call. A 401 drops the cached token and retries once with a fresh one. */
async function call(cfg: GscConfig, url: string, init: { method: "GET" | "POST"; body?: unknown }, deps: GscDeps): Promise<CallResult> {
  const fetchFn: FetchLike = deps.fetch ?? fetch;
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken(cfg, deps);
    let res: Response;
    try {
      res = await fetchFn(url, {
        method: init.method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new GscError(timeout ? timeoutProblem() : unavailableProblem());
    }
    const body = await res.json().catch(() => null);
    if (res.status === 401 && attempt === 0) {
      dropToken(cfg);
      continue;
    }
    return { status: res.status, body };
  }
  throw new GscError(unavailableProblem());
}

function apiError(res: CallResult, ctx: GscContext): GscError {
  const e = (res.body as ApiErrorBody | null)?.error;
  const reason = Array.isArray(e?.errors) ? (e.errors[0] as { reason?: unknown } | undefined)?.reason : undefined;
  // Status and Google's reason code only; never the message (it can quote the request) or any credential.
  console.error(`[gsc] api error: status=${res.status} reason=${typeof reason === "string" ? reason.slice(0, 40) : "none"}`);
  return new GscError(mapApiError(res.status, res.body as ApiErrorBody | null, ctx));
}

/**
 * Turns a "can't see this property" answer into the right panel using the sites the service account can see:
 * the same host in another form is a wrong GSC_SITE_URL; anything else means it hasn't been added as a user.
 */
export async function diagnoseNoAccess(cfg: GscConfig, deps: GscDeps = {}): Promise<GscProblem> {
  const ctx = { siteUrl: cfg.siteUrl, clientEmail: cfg.clientEmail };
  let sites: ReturnType<typeof parseSiteList> = [];
  try {
    const res = await call(cfg, sitesListUrl(deps.apiBase ?? GSC_API_BASE), { method: "GET" }, deps);
    if (res.status >= 200 && res.status < 300) sites = parseSiteList(res.body);
  } catch {
    // The list is only a hint.
  }
  const own = sites.find((s) => s.siteUrl === cfg.siteUrl);
  if (own) return noAccessProblem(ctx, own.permissionLevel === "siteUnverifiedUser");
  const host = siteHost(cfg.siteUrl);
  const similar = sites.filter((s) => s.permissionLevel !== "siteUnverifiedUser" && siteHost(s.siteUrl) === host).map((s) => s.siteUrl);
  return similar.length ? notFoundProblem(ctx, similar) : noAccessProblem(ctx);
}

/** sites.get: the property and the service account's permission on it. */
export async function checkProperty(cfg: GscConfig, deps: GscDeps = {}): Promise<{ siteUrl: string; permissionLevel: string }> {
  const ctx = { siteUrl: cfg.siteUrl, clientEmail: cfg.clientEmail };
  const res = await call(cfg, sitesGetUrl(cfg.siteUrl, deps.apiBase ?? GSC_API_BASE), { method: "GET" }, deps);
  if (res.status >= 200 && res.status < 300) {
    const site = parseSiteEntry(res.body);
    if (site?.permissionLevel === "siteUnverifiedUser") throw new GscError(noAccessProblem(ctx, true));
    return { siteUrl: site?.siteUrl ?? cfg.siteUrl, permissionLevel: site?.permissionLevel ?? "" };
  }
  const err = apiError(res, ctx);
  if (err.problem.kind === "no_access" || err.problem.kind === "not_found") throw new GscError(await diagnoseNoAccess(cfg, deps));
  throw err;
}

async function query(cfg: GscConfig, body: object, deps: GscDeps) {
  const res = await call(cfg, searchAnalyticsUrl(cfg.siteUrl, deps.apiBase ?? GSC_API_BASE), { method: "POST", body }, deps);
  if (res.status < 200 || res.status >= 300) throw apiError(res, { siteUrl: cfg.siteUrl, clientEmail: cfg.clientEmail });
  return parseRows(res.body);
}

export async function fetchSearchConsole(cfg: GscConfig, range: GscRange, deps: GscDeps = {}): Promise<GscData> {
  const site = await checkProperty(cfg, deps);
  const [daily, queries, pages, pairs] = await Promise.all([
    query(cfg, dailyRequest(range), deps),
    query(cfg, topRequest(range, "query", GSC_DETAIL_ROWS), deps),
    query(cfg, topRequest(range, "page", GSC_DETAIL_ROWS), deps),
    query(cfg, pairRequest(range), deps),
  ]);
  const { current, previous } = buildDays(range, daily);
  const hasData = daily.length > 0 || queries.length > 0 || pages.length > 0;
  return {
    siteUrl: site.siteUrl,
    permissionLevel: site.permissionLevel,
    range,
    current,
    previous,
    queries: toTopRows(queries, GSC_TOP_ROWS),
    pages: toTopRows(pages, GSC_TOP_ROWS),
    detail: { queries: toTopRows(queries, GSC_DETAIL_ROWS), pages: toTopRows(pages, GSC_DETAIL_ROWS), pairs: toPairRows(pairs) },
    hasData,
  };
}

/** What the page renders. The context (property and service account email) is safe to show. */
export type SearchConsoleResult =
  | { status: "not_connected"; problem: GscProblem; context: GscContext }
  | { status: "error"; problem: GscProblem; context: GscContext }
  | { status: "ok"; data: GscData; fetchedAt: string; context: GscContext };

/** Config check, then the (cached) load; every failure becomes a problem panel. */
export async function searchConsoleResult(
  range: GscRange,
  load: (cfg: GscConfig, range: GscRange) => Promise<{ data: GscData; fetchedAt: string }>,
  env: Record<string, string | undefined> = process.env,
): Promise<SearchConsoleResult> {
  const read = readGscConfig(env);
  if (!read.ok) {
    return { status: read.problem.kind === "missing" ? "not_connected" : "error", problem: read.problem, context: read.context };
  }
  const context = { siteUrl: read.config.siteUrl, clientEmail: read.config.clientEmail };
  try {
    const { data, fetchedAt } = await load(read.config, range);
    return { status: "ok", data, fetchedAt, context };
  } catch (e) {
    if (e instanceof GscError) return { status: "error", problem: e.problem, context };
    console.error("[gsc] unexpected failure");
    return { status: "error", problem: unavailableProblem(), context };
  }
}
