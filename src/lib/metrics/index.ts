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

const cachedShopify = unstable_cache(
  // `account` only feeds the cache key.
  async (range: DateRange, account: string) => {
    void account;
    return { data: await fetchShopifyMetrics(range), fetchedAt: new Date().toISOString() };
  },
  ["metrics-shopify-v3"],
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
  return shopifyResult(range, (r) => cachedShopify(r, shopifyKey()));
}

export function loadMeta(range: DateRange): Promise<SourceResult<MetaMetrics>> {
  return metaResult(range, (r) => cachedMeta(r, metaKey()));
}

export { checkMeta } from "./meta";
export { checkShopify } from "./shopify";
