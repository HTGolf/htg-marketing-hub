/** Shared shapes for the Shopify and Meta Ads connectors. Everything here is plain JSON (it is cached). */

export type RangeKey = "today" | "7d" | "30d" | "90d" | "mtd" | "last-month" | "ytd";

/** What the current period is compared with: the period just before, the same dates a year earlier, or nothing. */
export type Comparison = "previous" | "year" | "none";

/** How the trend chart groups days: daily up to about three months, weekly beyond. */
export type Granularity = "day" | "week";

export interface DateRange {
  /** Stable id of what was asked for: a preset key, or "YYYY-MM-DD_YYYY-MM-DD" for custom dates. */
  key: string;
  /** The preset, or null for custom dates. */
  preset: RangeKey | null;
  /** "30 days", "This month", "Nov 1 to Nov 30". */
  label: string;
  /** Inclusive calendar dates (YYYY-MM-DD) in the metrics time zone. */
  start: string;
  end: string;
  compare: Comparison;
  /** The comparison period; null when compare is "none". */
  prevStart: string | null;
  prevEnd: string | null;
  days: number;
  /** True when the current period is still running (it includes today), so comparisons stay neutral. */
  partial: boolean;
  /** A few words for deltas: "yesterday", "prior 7d", "last year"; empty with no comparison. */
  baseline: string;
  granularity: Granularity;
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
