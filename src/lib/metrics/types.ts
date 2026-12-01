/** Shared shapes for the Shopify and Meta Ads connectors. Everything here is plain JSON (it is cached). */

export type RangeKey = "today" | "7d" | "30d" | "90d";

export interface DateRange {
  key: RangeKey;
  /** Inclusive calendar dates (YYYY-MM-DD) in the metrics time zone. */
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
  days: number;
  /** True when the current period is still running (Today), so comparisons stay neutral. */
  partial: boolean;
  /** One-or-two word baseline for deltas: "yesterday", "prior 7d". */
  baseline: string;
}

/** What every connector returns. `missing` lists env var names only, never values. */
export type SourceResult<T> =
  | { status: "not_connected"; missing: string[] }
  | { status: "error"; message: string }
  | { status: "ok"; data: T; fetchedAt: string };

export interface ShopDay {
  date: string;
  sales: number;
  orders: number;
  /** null when the sessions report was unavailable. */
  sessions: number | null;
  /** Sessions that completed checkout (the numerator of Shopify's conversion rate). */
  convertedSessions: number | null;
  abandoned: number;
  abandonedValue: number;
}

export interface ShopifyMetrics {
  currency: string;
  current: ShopDay[];
  previous: ShopDay[];
  /** False when the sessions report could not be read (sales still show). */
  sessionsAvailable: boolean;
  /** True when there were more abandoned checkouts than the connector reads, so the count is a floor. */
  abandonedCapped: boolean;
  /**
   * Set when abandoned checkouts could not be read (sales still show): a full sentence for the page and a few
   * words for the tile. The abandoned counts are 0 then and must not be shown as numbers.
   */
  abandonedError?: { message: string; short: string } | null;
}

export interface MetaDay {
  date: string;
  spend: number;
  linkClicks: number;
  purchases: number;
  purchaseValue: number;
}

export interface TopAd {
  id: string;
  name: string;
  thumbnailUrl: string | null;
  spend: number;
  purchases: number;
  purchaseValue: number;
  roas: number | null;
  cpc: number | null;
  linkClicks: number;
  managerUrl: string;
}

export interface MetaMetrics {
  currency: string;
  current: MetaDay[];
  previous: MetaDay[];
  topAd: TopAd | null;
  /** Minimum spend an ad needed to be ranked. */
  minSpend: number;
}

export interface ConnectionStatus {
  source: "shopify" | "meta" | "images";
  status: "connected" | "not_connected" | "error";
  /** Shop or ad account name when connected. */
  detail?: string;
  message?: string;
  missing?: string[];
  /** Which credential style is in use, for the Settings page. */
  auth?: string;
  /** "permission": the credentials work but something the app needs was refused. */
  problem?: "permission";
}
