/**
 * Cached entry points for the Home page. Each source is cached for 10 minutes per date range (its exact dates
 * and comparison period are part of the key) and per account (so a different store or ad account never reads
 * another's numbers). Failures are not cached: the loaders throw, unstable_cache stores nothing, and the next
 * visit tries again.
 */
import { unstable_cache } from "next/cache";
import { fetchMetaMetrics, metaResult } from "./meta";
import { readMetaConfig } from "./meta-parse";
import { fetchShopifyMetrics, shopifyResult } from "./shopify";
import { readShopifyConfig } from "./shopify-parse";
import type { DateRange, MetaMetrics, ShopifyMetrics, SourceResult } from "./types";

export const METRICS_CACHE_SECONDS = 600;

// A partial result should still render the sales report, without making a checkout
// outage stick for ten minutes. Throw inside the cache and unwrap on this request.
class PartialShopify extends Error {
  constructor(readonly result: { data: ShopifyMetrics; fetchedAt: string }) {
    super("Shopify checkout metrics incomplete");
  }
}

const cachedShopify = unstable_cache(
  // `account` only feeds the cache key.
  async (range: DateRange, account: string) => {
    void account;
    const result = { data: await fetchShopifyMetrics(range), fetchedAt: new Date().toISOString() };
    if (result.data.abandonedError) throw new PartialShopify(result);
    return result;
  },
  ["metrics-shopify-v4"],
  { revalidate: METRICS_CACHE_SECONDS, tags: ["metrics"] },
);

const cachedMeta = unstable_cache(
  async (range: DateRange, account: string) => {
    void account;
    return { data: await fetchMetaMetrics(range), fetchedAt: new Date().toISOString() };
  },
  ["metrics-meta-v2"],
  { revalidate: METRICS_CACHE_SECONDS, tags: ["metrics"] },
);

function shopifyKey(): string {
  const c = readShopifyConfig();
  return c.ok ? `${c.baseUrl}|${c.domain}` : "none";
}
function metaKey(): string {
  const c = readMetaConfig();
  return c.ok ? `${c.baseUrl}|${c.accountId}` : "none";
}

export function loadShopify(range: DateRange): Promise<SourceResult<ShopifyMetrics>> {
  return shopifyResult(range, async (r) => {
    try {
      return await cachedShopify(r, shopifyKey());
    } catch (e) {
      if (e instanceof PartialShopify) return e.result;
      throw e;
    }
  });
}

export function loadMeta(range: DateRange): Promise<SourceResult<MetaMetrics>> {
  return metaResult(range, (r) => cachedMeta(r, metaKey()));
}

export { checkMeta } from "./meta";
export { checkShopify } from "./shopify";
