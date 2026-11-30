/**
 * Pure parts of the Shopify connector: configuration from env, ShopifyQL table parsing and building the
 * daily series. No network here, so it is unit tested.
 */
import { listDays } from "./range";
import type { DateRange, ShopDay } from "./types";

/** Admin GraphQL API version. shopifyqlQuery needs 2025-10 or later. */
export const SHOPIFY_API_VERSION = "2026-10";

export type ShopifyAuth = { kind: "token"; token: string } | { kind: "client"; clientId: string; clientSecret: string };

export type ShopifyConfig =
  | { ok: false; missing: string[] }
  | { ok: true; domain: string; baseUrl: string; auth: ShopifyAuth };

/** "htgolf", "htgolf.myshopify.com" or "https://htgolf.myshopify.com/" -> "htgolf.myshopify.com". */
export function normalizeShopDomain(value: string): string {
  let v = value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (v && !v.includes(".")) v = `${v}.myshopify.com`;
  return v;
}

/**
 * Two credential styles are accepted:
 * - SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET: an app made in the Shopify Dev Dashboard (the current way);
 *   exchanged for a 24-hour token with the client credentials grant.
 * - SHOPIFY_ADMIN_TOKEN: a static Admin API token from a custom app created in the store admin before 2026.
 * SHOPIFY_API_BASE_URL overrides https://<store domain> (used by the end-to-end mocks).
 */
export function readShopifyConfig(env: Record<string, string | undefined> = process.env): ShopifyConfig {
  const domain = normalizeShopDomain(env.SHOPIFY_STORE_DOMAIN ?? "");
  const token = env.SHOPIFY_ADMIN_TOKEN?.trim();
  const clientId = env.SHOPIFY_CLIENT_ID?.trim();
  const clientSecret = env.SHOPIFY_CLIENT_SECRET?.trim();
  const missing: string[] = [];
  if (!domain) missing.push("SHOPIFY_STORE_DOMAIN");
  if (!token && !(clientId && clientSecret)) {
    if (clientId && !clientSecret) missing.push("SHOPIFY_CLIENT_SECRET");
    else if (clientSecret && !clientId) missing.push("SHOPIFY_CLIENT_ID");
    else missing.push("SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET");
  }
  if (missing.length) return { ok: false, missing };
  const baseUrl = (env.SHOPIFY_API_BASE_URL?.trim() || `https://${domain}`).replace(/\/+$/, "");
  const auth: ShopifyAuth =
    clientId && clientSecret ? { kind: "client", clientId, clientSecret } : { kind: "token", token: token! };
  return { ok: true, domain, baseUrl, auth };
}

type Cell = string | number | null | undefined;
export interface ShopifyqlTable {
  columns?: { name: string; dataType?: string }[] | null;
  rows?: unknown;
}

/** ShopifyQL rows keyed by column name. Accepts rows as objects (documented) or as arrays aligned to columns. */
export function tableRows(table: ShopifyqlTable | null | undefined): Record<string, Cell>[] {
  if (!table) return [];
  let rows = table.rows;
  if (typeof rows === "string") {
    try {
      rows = JSON.parse(rows);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(rows)) return [];
  const names = (table.columns ?? []).map((c) => c.name);
  return rows.map((row) => {
    if (Array.isArray(row)) return Object.fromEntries(names.map((n, i) => [n, row[i] as Cell]));
    return (row ?? {}) as Record<string, Cell>;
  });
}

/** "2547.83" -> 2547.83; null/blank -> 0. */
export function num(v: Cell): number {
  if (v == null || v === "") return 0;
  const n = typeof v === "number" ? v : Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/** Day cells may come back as "2026-11-01" or a full timestamp. */
export function dayOf(v: Cell): string | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(v);
  return m ? m[1] : null;
}

/** Calendar date of an instant in a time zone. */
export function localDate(iso: string, timeZone: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export interface CheckoutNode {
  createdAt: string;
  completedAt?: string | null;
  totalPriceSet?: { shopMoney?: { amount?: string | null; currencyCode?: string | null } | null } | null;
}

/**
 * Builds aligned daily rows for the current and previous periods. Days the reports leave out count as zero sales;
 * sessions stay null when the sessions report was unavailable. Checkouts that later completed are not abandoned.
 */
export function buildShopDays(
  range: DateRange,
  salesRows: Record<string, Cell>[],
  sessionRows: Record<string, Cell>[] | null,
  checkouts: CheckoutNode[],
  timeZone: string,
): { current: ShopDay[]; previous: ShopDay[] } {
  const sales = new Map<string, { sales: number; orders: number }>();
  for (const r of salesRows) {
    const day = dayOf(r.day);
    if (day) sales.set(day, { sales: num(r.total_sales), orders: num(r.orders) });
  }
  const sessions = new Map<string, { sessions: number; converted: number }>();
  for (const r of sessionRows ?? []) {
    const day = dayOf(r.day);
    if (day) sessions.set(day, { sessions: num(r.sessions), converted: num(r.sessions_that_completed_checkout) });
  }
  const abandoned = new Map<string, { count: number; value: number }>();
  for (const c of checkouts) {
    if (c.completedAt) continue;
    const day = localDate(c.createdAt, timeZone);
    if (!day) continue;
    const prev = abandoned.get(day) ?? { count: 0, value: 0 };
    prev.count += 1;
    prev.value += num(c.totalPriceSet?.shopMoney?.amount ?? null);
    abandoned.set(day, prev);
  }
  const row = (date: string): ShopDay => {
    const s = sales.get(date);
    const v = sessionRows ? sessions.get(date) : undefined;
    const a = abandoned.get(date);
    return {
      date,
      sales: s?.sales ?? 0,
      orders: s?.orders ?? 0,
      sessions: sessionRows ? (v?.sessions ?? 0) : null,
      convertedSessions: sessionRows ? (v?.converted ?? 0) : null,
      abandoned: a?.count ?? 0,
      abandonedValue: Math.round((a?.value ?? 0) * 100) / 100,
    };
  };
  return {
    current: listDays(range.start, range.end).map(row),
    previous: listDays(range.prevStart, range.prevEnd).map(row),
  };
}

/** ShopifyQL for daily sales across both periods. Dates are inclusive. */
export function salesQuery(range: DateRange): string {
  return `FROM sales SHOW total_sales, orders TIMESERIES day SINCE ${range.prevStart} UNTIL ${range.end} ORDER BY day ASC`;
}

/** ShopifyQL for daily sessions and sessions that completed checkout (Shopify's conversion rate numerator). */
export function sessionsQuery(range: DateRange): string {
  return `FROM sessions SHOW sessions, sessions_that_completed_checkout TIMESERIES day SINCE ${range.prevStart} UNTIL ${range.end} ORDER BY day ASC`;
}

/** Admin search syntax for checkouts created in both periods (a day of slack each side for time zones). */
export function abandonedSearch(range: DateRange): string {
  const [y, m, d] = range.prevStart.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  const [y2, m2, d2] = range.end.split("-").map(Number);
  const to = new Date(Date.UTC(y2, m2 - 1, d2 + 2)).toISOString().slice(0, 10);
  return `created_at:>=${from} AND created_at:<${to}`;
}

/** Short, safe messages for the page. Never includes tokens or response bodies. */
export function shopifyErrorMessage(kind: "http" | "graphql" | "timeout" | "network" | "token", status?: number): string {
  if (kind === "timeout") return "Shopify took too long to answer.";
  if (kind === "network") return "Couldn't reach Shopify.";
  if (kind === "token") {
    return status === 400 || status === 401 || status === 404
      ? "Shopify rejected the app's client ID or secret."
      : "Couldn't get an access token from Shopify.";
  }
  if (kind === "graphql") return "Shopify couldn't run the report. Check the app's scopes.";
  if (status === 401) return "Shopify rejected the access token.";
  if (status === 402) return "The Shopify store is unavailable (billing).";
  if (status === 403) return "The Shopify app is missing a permission (scope).";
  if (status === 404) return "Shopify store not found. Check SHOPIFY_STORE_DOMAIN.";
  if (status === 429) return "Shopify is rate limiting requests. Try again in a minute.";
  return `Shopify returned an error${status ? ` (${status})` : ""}.`;
}
