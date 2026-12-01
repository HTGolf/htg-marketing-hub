/**
 * Pure parts of the Search Console connector: date ranges, request URLs and bodies, response parsing and the
 * comparison maths. No network here, so it is unit tested.
 *
 * Search Analytics (developers.google.com/webmaster-tools/v1/searchanalytics/query): POST
 * https://www.googleapis.com/webmasters/v3/sites/{siteUrl}/searchAnalytics/query with startDate / endDate
 * (YYYY-MM-DD, Pacific time, inclusive), dimensions, type ("web"), rowLimit (1 to 25,000; default 1,000).
 * Rows carry keys[], clicks, impressions, ctr (0 to 1) and position. Days without data are left out, and only
 * finalised data is returned unless dataState is "all".
 */
import { addDays, listDays, metricsToday } from "@/lib/metrics/range";

export const GSC_API_BASE = "https://www.googleapis.com/webmasters/v3";
/** Search Console dates are Pacific time. */
export const GSC_TIME_ZONE = "America/Los_Angeles";
/** Finalised numbers lag by a couple of days, so ranges end three days ago. */
export const GSC_LAG_DAYS = 3;
export const GSC_TOP_ROWS = 25;
/**
 * Rows read for the opportunity rules (keyword opportunities). The top tables still show GSC_TOP_ROWS; the rules
 * look further down the list, where "close to the top" queries usually are. Well under Google's 25,000 row limit.
 */
export const GSC_DETAIL_ROWS = 250;
/** Query and page pairs (which page Google shows for which query), for mapping a query to the page to improve. */
export const GSC_PAIR_ROWS = 1000;

export type GscRangeKey = "7d" | "28d" | "90d";
export const GSC_RANGE_KEYS: GscRangeKey[] = ["7d", "28d", "90d"];
export const GSC_DEFAULT_RANGE: GscRangeKey = "28d";
export const GSC_RANGE_LABEL: Record<GscRangeKey, string> = { "7d": "7 days", "28d": "28 days", "90d": "90 days" };
const GSC_RANGE_DAYS: Record<GscRangeKey, number> = { "7d": 7, "28d": 28, "90d": 90 };

export interface GscRange {
  key: GscRangeKey;
  label: string;
  start: string;
  end: string;
  /** The same number of days just before. */
  prevStart: string;
  prevEnd: string;
  days: number;
}

/** `?range=` to a key; anything else is 28 days. */
export function parseGscRange(value: string | string[] | undefined | null): GscRangeKey {
  const v = Array.isArray(value) ? value[0] : value;
  return GSC_RANGE_KEYS.includes(v as GscRangeKey) ? (v as GscRangeKey) : GSC_DEFAULT_RANGE;
}

/** Today in Search Console's time zone. */
export function gscToday(now: Date = new Date()): string {
  return metricsToday(now, GSC_TIME_ZONE);
}

/** Whole days ending three days before today, and the period just before for comparison. */
export function resolveGscRange(key: GscRangeKey, today: string): GscRange {
  const days = GSC_RANGE_DAYS[key];
  const end = addDays(today, -GSC_LAG_DAYS);
  const start = addDays(end, -(days - 1));
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));
  return { key, label: GSC_RANGE_LABEL[key], start, end, prevStart, prevEnd, days };
}

/** Link for a range on the Search and AI page; the default is the bare path. */
export function gscRangeHref(key: GscRangeKey): string {
  return key === GSC_DEFAULT_RANGE ? "/seo/search" : `/seo/search?range=${key}`;
}

/** The property in a URL path: every reserved character encoded ("sc-domain%3Aexample.com"). */
export function siteUrlPath(siteUrl: string): string {
  return encodeURIComponent(siteUrl);
}

export function sitesGetUrl(siteUrl: string, base = GSC_API_BASE): string {
  return `${base}/sites/${siteUrlPath(siteUrl)}`;
}

export function sitesListUrl(base = GSC_API_BASE): string {
  return `${base}/sites`;
}

export function searchAnalyticsUrl(siteUrl: string, base = GSC_API_BASE): string {
  return `${base}/sites/${siteUrlPath(siteUrl)}/searchAnalytics/query`;
}

export interface SearchAnalyticsBody {
  startDate: string;
  endDate: string;
  dimensions?: ("date" | "query" | "page")[];
  type: "web";
  rowLimit: number;
}

/** One request for both periods, by day (at most 180 rows, well under the row limit). */
export function dailyRequest(range: GscRange): SearchAnalyticsBody {
  return { startDate: range.prevStart, endDate: range.end, dimensions: ["date"], type: "web", rowLimit: 1000 };
}

/** Top queries or pages in the current period. Google sorts by clicks, highest first. */
export function topRequest(range: GscRange, dimension: "query" | "page", limit = GSC_TOP_ROWS): SearchAnalyticsBody {
  return { startDate: range.start, endDate: range.end, dimensions: [dimension], type: "web", rowLimit: limit };
}

/**
 * Query and page together (one row per pair) in the current period. Google allows grouping by several dimensions
 * at once; rows come sorted by clicks, highest first.
 */
export function pairRequest(range: GscRange, limit = GSC_PAIR_ROWS): SearchAnalyticsBody {
  return { startDate: range.start, endDate: range.end, dimensions: ["query", "page"], type: "web", rowLimit: limit };
}

export interface GscRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Response rows, keeping only well formed ones. A body with no `rows` (no data yet) is an empty list. */
export function parseRows(body: unknown): GscRow[] {
  const rows = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  const out: GscRow[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const keys = Array.isArray(o.keys) ? o.keys.filter((k): k is string => typeof k === "string") : [];
    out.push({ keys, clicks: num(o.clicks), impressions: num(o.impressions), ctr: num(o.ctr), position: num(o.position) });
  }
  return out;
}

export interface GscDay {
  date: string;
  clicks: number;
  impressions: number;
  /** null on a day with no impressions. */
  ctr: number | null;
  position: number | null;
}

/** Daily rows to aligned current and previous series; days Google left out are zero. */
export function buildDays(range: GscRange, rows: GscRow[]): { current: GscDay[]; previous: GscDay[] } {
  const byDay = new Map<string, GscRow>();
  for (const r of rows) {
    const date = r.keys[0]?.slice(0, 10);
    if (date) byDay.set(date, r);
  }
  const day = (date: string): GscDay => {
    const r = byDay.get(date);
    if (!r || r.impressions <= 0) return { date, clicks: r?.clicks ?? 0, impressions: 0, ctr: null, position: null };
    return { date, clicks: r.clicks, impressions: r.impressions, ctr: r.clicks / r.impressions, position: r.position };
  };
  return { current: listDays(range.start, range.end).map(day), previous: listDays(range.prevStart, range.prevEnd).map(day) };
}

export interface GscTotals {
  clicks: number;
  impressions: number;
  /** Clicks / impressions for the period; null with no impressions. */
  ctr: number | null;
  /** Average position weighted by impressions (how Search Console averages); null with no impressions. */
  position: number | null;
}

export function summarizeDays(days: GscDay[]): GscTotals {
  let clicks = 0;
  let impressions = 0;
  let weighted = 0;
  for (const d of days) {
    clicks += d.clicks;
    impressions += d.impressions;
    if (d.position != null) weighted += d.position * d.impressions;
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : null,
    position: impressions > 0 ? weighted / impressions : null,
  };
}

export interface GscTopRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export function toTopRows(rows: GscRow[], limit = GSC_TOP_ROWS): GscTopRow[] {
  return rows
    .filter((r) => r.keys[0])
    .slice(0, limit)
    .map((r) => ({ key: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }));
}

export interface GscPairRow {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

/** Rows of a pairRequest; rows without both keys are dropped. */
export function toPairRows(rows: GscRow[], limit = GSC_PAIR_ROWS): GscPairRow[] {
  return rows
    .filter((r) => r.keys[0] && r.keys[1])
    .slice(0, limit)
    .map((r) => ({ query: r.keys[0], page: r.keys[1], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }));
}

export interface PositionChange {
  /** Places moved: positive is better (closer to the top). */
  places: number;
  text: string;
  direction: "up" | "down" | "flat";
  tone: "good" | "bad" | "neutral";
}

/**
 * Change in average position. Lower is better, so going from 12.4 to 9.1 is "3.3 places" up and good.
 * Null when either period has no position.
 */
export function positionChange(cur: number | null, prev: number | null): PositionChange | null {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev)) return null;
  const places = Math.round((prev - cur) * 10) / 10;
  if (places === 0) return { places: 0, text: "±0 places", direction: "flat", tone: "neutral" };
  const abs = Math.abs(places);
  return {
    places,
    text: `${abs.toFixed(1)} ${abs === 1 ? "place" : "places"}`,
    direction: places > 0 ? "up" : "down",
    tone: places > 0 ? "good" : "bad",
  };
}

/** "/products/junior-set" for a page on the property's site, the full address otherwise. */
export function shortPage(url: string): string {
  try {
    const u = new URL(url);
    const path = `${u.pathname}${u.search}`;
    return path === "/" ? `${u.hostname}/` : path;
  } catch {
    return url;
  }
}

/** Average position to one decimal ("4.2"); "—" for none. */
export function formatPosition(n: number | null | undefined): string {
  return n == null || !Number.isFinite(n) || n <= 0 ? "—" : n.toFixed(1);
}

export interface SiteEntry {
  siteUrl: string;
  permissionLevel: string;
}

export function parseSiteEntry(body: unknown): SiteEntry | null {
  const o = body as { siteUrl?: unknown; permissionLevel?: unknown } | null;
  if (!o || typeof o.siteUrl !== "string") return null;
  return { siteUrl: o.siteUrl, permissionLevel: typeof o.permissionLevel === "string" ? o.permissionLevel : "" };
}

export function parseSiteList(body: unknown): SiteEntry[] {
  const list = (body as { siteEntry?: unknown } | null)?.siteEntry;
  if (!Array.isArray(list)) return [];
  return list.map(parseSiteEntry).filter((s): s is SiteEntry => s !== null);
}

export const PERMISSION_LABEL: Record<string, string> = {
  siteOwner: "Owner",
  siteFullUser: "Full user",
  siteRestrictedUser: "Restricted user",
  siteUnverifiedUser: "Unverified",
};
