/**
 * Pure parts of the Meta Ads connector: configuration, Insights row parsing, purchase extraction and
 * top-ad ranking. No network here, so it is unit tested.
 */
import { ratio } from "./calc";
import { listDays } from "./range";
import type { DateRange, MetaDay, TopAd } from "./types";

/** Graph API / Marketing API version. */
export const META_API_VERSION = "v26.0";

export type MetaConfig =
  | { ok: false; missing: string[] }
  | { ok: true; token: string; accountId: string; baseUrl: string };

/** "act_123", "123" -> "123" (digits only), or "" when it isn't an id. */
export function normalizeAdAccountId(value: string): string {
  const v = value.trim().replace(/^act_/i, "");
  return /^\d+$/.test(v) ? v : "";
}

/** META_API_BASE_URL overrides https://graph.facebook.com (used by the end-to-end mocks). */
export function readMetaConfig(env: Record<string, string | undefined> = process.env): MetaConfig {
  const token = env.META_ACCESS_TOKEN?.trim() ?? "";
  const accountId = normalizeAdAccountId(env.META_AD_ACCOUNT_ID ?? "");
  const missing: string[] = [];
  if (!token) missing.push("META_ACCESS_TOKEN");
  if (!accountId) missing.push("META_AD_ACCOUNT_ID");
  if (missing.length) return { ok: false, missing };
  const baseUrl = (env.META_API_BASE_URL?.trim() || "https://graph.facebook.com").replace(/\/+$/, "");
  return { ok: true, token, accountId, baseUrl };
}

export interface ActionStat {
  action_type?: string;
  value?: string | number;
}

/**
 * Purchases appear under several overlapping action types. omni_purchase is Meta's de-duplicated total across
 * web, app and offline; fall back to purchase, then the pixel-specific type. Never add them together.
 */
export const PURCHASE_ACTION_TYPES = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"];

export function pickAction(list: ActionStat[] | null | undefined, types: string[] = PURCHASE_ACTION_TYPES): number {
  if (!Array.isArray(list)) return 0;
  for (const type of types) {
    const hit = list.find((a) => a.action_type === type);
    if (hit) {
      const n = typeof hit.value === "number" ? hit.value : Number.parseFloat(hit.value ?? "");
      return Number.isFinite(n) ? n : 0;
    }
  }
  return 0;
}

function n(v: unknown): number {
  const x = typeof v === "number" ? v : Number.parseFloat(String(v ?? ""));
  return Number.isFinite(x) ? x : 0;
}

export interface InsightRow {
  date_start?: string;
  date_stop?: string;
  ad_id?: string;
  ad_name?: string;
  spend?: string;
  inline_link_clicks?: string;
  actions?: ActionStat[];
  action_values?: ActionStat[];
  account_currency?: string;
}

/** Daily account rows to aligned current and previous series. Days with no delivery are zero. */
export function buildMetaDays(range: DateRange, rows: InsightRow[]): { current: MetaDay[]; previous: MetaDay[] } {
  const byDay = new Map<string, MetaDay>();
  for (const r of rows) {
    const date = r.date_start?.slice(0, 10);
    if (!date) continue;
    byDay.set(date, {
      date,
      spend: n(r.spend),
      linkClicks: n(r.inline_link_clicks),
      purchases: pickAction(r.actions),
      purchaseValue: pickAction(r.action_values),
    });
  }
  const row = (date: string): MetaDay => byDay.get(date) ?? { date, spend: 0, linkClicks: 0, purchases: 0, purchaseValue: 0 };
  return {
    current: listDays(range.start, range.end).map(row),
    previous: range.prevStart && range.prevEnd ? listDays(range.prevStart, range.prevEnd).map(row) : [],
  };
}

/** An ad needs real spend to be ranked: $10 or 5% of the account's spend, whichever is more. */
export function minSpendFor(accountSpend: number): number {
  return Math.max(10, Math.round(accountSpend * 0.05 * 100) / 100);
}

export interface AdCandidate {
  id: string;
  name: string;
  spend: number;
  linkClicks: number;
  purchases: number;
  purchaseValue: number;
}

export function adCandidates(rows: InsightRow[]): AdCandidate[] {
  return rows
    .filter((r) => r.ad_id)
    .map((r) => ({
      id: String(r.ad_id),
      name: r.ad_name?.trim() || "Untitled ad",
      spend: n(r.spend),
      linkClicks: n(r.inline_link_clicks),
      purchases: pickAction(r.actions),
      purchaseValue: pickAction(r.action_values),
    }));
}

/**
 * Top performing ad: most Meta-attributed purchase value, ties broken by ROAS, among ads that spent at least
 * `minSpend` and made a sale. Returns null when no ad qualifies.
 */
export function rankTopAd(ads: AdCandidate[], minSpend: number): AdCandidate | null {
  const eligible = ads.filter((a) => a.spend >= minSpend && a.purchaseValue > 0);
  eligible.sort((a, b) => {
    if (b.purchaseValue !== a.purchaseValue) return b.purchaseValue - a.purchaseValue;
    return (ratio(b.purchaseValue, b.spend) ?? 0) - (ratio(a.purchaseValue, a.spend) ?? 0);
  });
  return eligible[0] ?? null;
}

/** Opens the ad in Ads Manager, selected. */
export function adsManagerUrl(accountId: string, adId: string): string {
  const q = new URLSearchParams({ act: accountId, selected_ad_ids: adId });
  return `https://adsmanager.facebook.com/adsmanager/manage/ads?${q.toString()}`;
}

export function toTopAd(ad: AdCandidate, accountId: string, thumbnailUrl: string | null): TopAd {
  return {
    id: ad.id,
    name: ad.name,
    thumbnailUrl,
    spend: ad.spend,
    purchases: ad.purchases,
    purchaseValue: ad.purchaseValue,
    roas: ratio(ad.purchaseValue, ad.spend),
    cpc: ratio(ad.spend, ad.linkClicks),
    linkClicks: ad.linkClicks,
    managerUrl: adsManagerUrl(accountId, ad.id),
  };
}

/** Only http(s) image URLs are shown. */
export function safeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Graph API error body -> short safe message. Never echoes Meta's text (it can include ids). */
export function metaErrorMessage(status: number | undefined, error?: { code?: number; error_subcode?: number; type?: string } | null): string {
  const code = error?.code;
  if (code === 190) return "Meta rejected the access token. It may have expired: create a new one and update META_ACCESS_TOKEN.";
  if (code === 10 || code === 200 || (code !== undefined && code >= 200 && code < 300)) {
    return "The Meta token can't read this ad account. Give it ads_read and access to the account.";
  }
  if (code === 100) return "Meta didn't recognise the request. Check META_AD_ACCOUNT_ID.";
  if (code === 4 || code === 17 || code === 613 || code === 80004 || status === 429) {
    return "Meta is rate limiting requests. Try again in a few minutes.";
  }
  if (status && status >= 500) return "Meta Ads didn't respond properly. Try again in a minute.";
  return `Meta Ads returned an error${status ? ` (${status})` : ""}.`;
}
