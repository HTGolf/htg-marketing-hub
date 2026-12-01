import { cache } from "react";
import { loadMeta, loadShopify } from "./index";
import { resolveRange } from "./range";
import type { RangeKey } from "./types";

/**
 * Both sources for one request, loaded side by side. Each result is independent: one failing never blanks
 * the other. React's cache() shares the result between the header pill and the performance section.
 */
export const getPerformance = cache(async (key: RangeKey, today: string) => {
  const range = resolveRange(key, today);
  const [shopify, meta] = await Promise.all([loadShopify(range), loadMeta(range)]);
  return { range, shopify, meta };
});
