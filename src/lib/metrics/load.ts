import { cache } from "react";
import { loadMeta, loadShopify } from "./index";
import { RANGE_KEYS, isIsoDate, resolveCustom, resolveRange } from "./range";
import type { Comparison, DateRange, RangeKey } from "./types";

/**
 * A range from its key ("30d", or "YYYY-MM-DD_YYYY-MM-DD" for dates already checked by parseRangeParams).
 * Null for anything else.
 */
export function rangeFromKey(key: string, compare: Comparison, today: string): DateRange | null {
  if (RANGE_KEYS.includes(key as RangeKey)) return resolveRange(key as RangeKey, today, compare);
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(key);
  if (!m || !isIsoDate(m[1]) || !isIsoDate(m[2]) || m[1] > m[2]) return null;
  return resolveCustom(m[1], m[2], today, compare);
}

/**
 * Both sources for one request, loaded side by side. Each result is independent: one failing never blanks
 * the other. React's cache() shares the result between the header pill, the performance section and the
 * suggestions panel (its arguments are plain strings so the cache matches).
 */
export const getPerformance = cache(async (key: string, compare: Comparison, today: string) => {
  const range = rangeFromKey(key, compare, today) ?? resolveRange("30d", today, compare);
  const [shopify, meta] = await Promise.all([loadShopify(range), loadMeta(range)]);
  return { range, shopify, meta };
});
