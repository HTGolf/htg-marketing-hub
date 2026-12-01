/** Home performance: the numbers for one date range and comparison, the same ones the page shows. */
import { performanceSummary } from "@/lib/assistant/performance";
import { getPerformance } from "@/lib/metrics/load";
import { COMPARISONS, RANGE_KEYS, metricsToday, parseRangeParams } from "@/lib/metrics/range";
import type { Comparison, DateRange, MetaMetrics, RangeKey, ShopifyMetrics, SourceResult } from "@/lib/metrics/types";
import type { ScopeInput, SuggestionScope } from "../scope";

/** "30d|previous", "2026-01-01_2026-03-31|year". */
export function homeScopeKey(range: Pick<DateRange, "key" | "compare">): string {
  return `${range.key}|${range.compare}`;
}

export function homeInput(range: DateRange, shopify: SourceResult<ShopifyMetrics>, meta: SourceResult<MetaMetrics>): ScopeInput {
  const none = shopify.status !== "ok" && meta.status !== "ok";
  return {
    summary: performanceSummary(range, shopify, meta),
    skipModelNote: none
      ? "Neither Shopify nor Meta Ads numbers are available for this range, so there is nothing to base suggestions on yet. Connect them in Settings, or try again when they load."
      : null,
  };
}

export const homeScope: SuggestionScope = {
  about: "Home sales and ads performance for one date range",
  guidance:
    "Focus on turning ad spend into sales: return per $1 against the $6 goal (ROAS 6x), spend, cost per click, conversion rate, abandoned carts and the top ad. Compare with the comparison period when one is given. Blended return includes sales ads did not drive; never call it ROAS.",
  normalizeKey(key) {
    const [rangeKey, compare, extra] = key.split("|");
    if (extra !== undefined || !COMPARISONS.includes(compare as Comparison)) return null;
    if (RANGE_KEYS.includes(rangeKey as RangeKey)) return key;
    const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(rangeKey ?? "");
    if (!m) return null;
    // Custom dates must already be valid and inside the limits (no clamping here).
    const { range, notice } = parseRangeParams({ from: m[1], to: m[2], compare }, metricsToday());
    return notice ? null : homeScopeKey(range);
  },
  async buildInput(_supabase, key) {
    const [rangeKey, compare] = key.split("|");
    const { range, shopify, meta } = await getPerformance(rangeKey, compare as Comparison, metricsToday());
    return homeInput(range, shopify, meta);
  },
};
