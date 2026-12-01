/**
 * The get_performance tool: the same sources, cache and sums as Home, written out for the model with the
 * exact date range and the comparison period. Sources that are not connected or failing say so plainly.
 * performanceSummary is also the input for Home's saved suggestions, so it must stay deterministic (no fetch
 * times, nothing random).
 */
import { ROAS_TARGET, blendedReturn, summarizeMeta, summarizeShop } from "@/lib/metrics/calc";
import { countExact, moneyExact, multiple, percent } from "@/lib/metrics/format";
import { loadMeta, loadShopify } from "@/lib/metrics";
import { metricsToday, resolveRange, METRICS_TIME_ZONE } from "@/lib/metrics/range";
import type { DateRange, MetaMetrics, RangeKey, ShopifyMetrics, SourceResult } from "@/lib/metrics/types";

function shopBlock(days: ShopifyMetrics["current"], currency: string, abandonedCapped: boolean, abandonedOk = true) {
  const t = summarizeShop(days);
  return {
    total_sales: moneyExact(t.sales, currency),
    orders: countExact(t.orders),
    visitors: t.sessions == null ? "unavailable" : countExact(t.sessions),
    conversion_rate: t.conversion == null ? "unavailable" : percent(t.conversion),
    abandoned_carts: abandonedOk ? `${countExact(t.abandoned)}${abandonedCapped ? "+" : ""}` : "unavailable",
    abandoned_cart_value: abandonedOk ? moneyExact(t.abandonedValue, currency) : "unavailable",
  };
}

function metaBlock(days: MetaMetrics["current"], currency: string) {
  const t = summarizeMeta(days);
  return {
    ad_spend: moneyExact(t.spend, currency),
    link_clicks: countExact(t.linkClicks),
    cpc: t.cpc == null ? "n/a" : moneyExact(t.cpc, currency),
    purchases: countExact(t.purchases),
    attributed_sales: moneyExact(t.purchaseValue, currency),
    roas: t.roas == null ? "n/a" : multiple(t.roas),
    return_per_1_dollar: t.roas == null ? "n/a" : moneyExact(t.roas, currency),
  };
}

function notOk(name: string, result: SourceResult<unknown>) {
  if (result.status === "not_connected") {
    return {
      status: "not connected",
      note: `${name} isn't connected (missing ${result.missing.join(", ")}). There are no ${name} numbers; do not estimate them.`,
    };
  }
  if (result.status === "error") {
    return { status: "error", note: `${name} could not be loaded right now: ${result.message}. Do not estimate these numbers.` };
  }
  return null;
}

export async function performanceSnapshot(key: RangeKey, now: Date = new Date()) {
  const range = resolveRange(key, metricsToday(now));
  const [shopify, meta] = await Promise.all([loadShopify(range), loadMeta(range)]);
  return performanceSummary(range, shopify, meta);
}

function comparisonNote(range: DateRange): string | undefined {
  if (range.compare === "none") return "No comparison period was chosen.";
  if (range.compare === "year") return "Compared with the same dates a year earlier.";
  if (range.preset === "today") return "Today is still running, so it is compared with all of yesterday.";
  if (range.partial) return "The range includes today, which is still running.";
  return undefined;
}

/** The numbers for one range as plain JSON for a model: exact sums, formatted money, sources' status. */
export function performanceSummary(range: DateRange, shopify: SourceResult<ShopifyMetrics>, meta: SourceResult<MetaMetrics>) {
  const comparing = range.compare !== "none";
  const shop = shopify.status === "ok" ? shopify.data : null;
  const ads = meta.status === "ok" ? meta.data : null;

  const shopCur = shop ? summarizeShop(shop.current) : null;
  const shopPrev = shop ? summarizeShop(shop.previous) : null;
  const adCur = ads ? summarizeMeta(ads.current) : null;
  const adPrev = ads ? summarizeMeta(ads.previous) : null;
  const sameCurrency = !shop || !ads || shop.currency === ads.currency;
  const blended = shopCur && adCur && sameCurrency ? blendedReturn(shopCur.sales, adCur.spend) : null;
  const blendedPrev = shopPrev && adPrev && sameCurrency ? blendedReturn(shopPrev.sales, adPrev.spend) : null;

  return {
    range: {
      label: range.label,
      from: range.start,
      to: range.end,
      days: range.days,
      compared_with: comparing ? { from: range.prevStart, to: range.prevEnd } : null,
      time_zone: METRICS_TIME_ZONE,
      note: comparisonNote(range),
    },
    shopify: shop
      ? {
          status: "connected",
          currency: shop.currency,
          current: shopBlock(shop.current, shop.currency, shop.abandonedCapped, !shop.abandonedError),
          previous: comparing ? shopBlock(shop.previous, shop.currency, false, !shop.abandonedError) : undefined,
          note: shop.abandonedError ? `Abandoned carts are unavailable: ${shop.abandonedError.message}` : undefined,
        }
      : notOk("Shopify", shopify),
    meta_ads: ads
      ? {
          status: "connected",
          currency: ads.currency,
          goal: `${moneyExact(ROAS_TARGET, ads.currency)} back for every $1 of Meta ad spend (ROAS ${multiple(ROAS_TARGET)})`,
          current: metaBlock(ads.current, ads.currency),
          previous: comparing ? metaBlock(ads.previous, ads.currency) : undefined,
          top_ad: ads.topAd
            ? {
                name: ads.topAd.name,
                spend: moneyExact(ads.topAd.spend, ads.currency),
                attributed_sales: moneyExact(ads.topAd.purchaseValue, ads.currency),
                purchases: countExact(ads.topAd.purchases),
                roas: ads.topAd.roas == null ? "n/a" : multiple(ads.topAd.roas),
              }
            : null,
        }
      : notOk("Meta Ads", meta),
    blended_return_per_1_dollar:
      blended == null
        ? "n/a (needs both Shopify and Meta Ads with spend)"
        : {
            current: moneyExact(blended, shop?.currency),
            previous: !comparing ? undefined : blendedPrev == null ? "n/a" : moneyExact(blendedPrev, shop?.currency),
            note: "All Shopify sales divided by Meta spend. Includes sales ads did not drive; never call it ROAS.",
          },
  };
}
