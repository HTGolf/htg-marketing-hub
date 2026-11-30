/**
 * Home performance section. The screen's one question: is our ad money turning into sales, and what is
 * driving it? Order: the answer (return per $1 against the $6 goal) → KPI cards by source → daily trend and
 * the top ad. Deviation from a single KPI strip: tiles are grouped by source so a missing or failing
 * connection reads as one calm note per source while the other keeps working.
 */
import Link from "next/link";
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, RefreshIcon } from "@/components/ui/icons";
import {
  ROAS_TARGET,
  TINY_BASE,
  blendedReturn,
  bulletMax,
  computeDelta,
  ratio,
  summarizeMeta,
  summarizeShop,
  type Better,
  type DeltaView,
} from "@/lib/metrics/calc";
import { NO_DATA, countCompact, countExact, moneyCents, moneyCompact, moneyExact, multiple, percent } from "@/lib/metrics/format";
import { getPerformance } from "@/lib/metrics/load";
import { clockTime } from "@/lib/metrics/range";
import type { DateRange, MetaMetrics, RangeKey, ShopifyMetrics, SourceResult } from "@/lib/metrics/types";
import { formatShortDate } from "@/lib/format";
import { BulletBar, Sparkline, TrendChart } from "./charts";

/** Spend below this is too little to call a missed goal a problem. */
const MEANINGFUL_SPEND = 50;

function DeltaLine({ view, baseline }: { view: DeltaView; baseline: string }) {
  if (view.kind === "none") return <span className="text-muted">{NO_DATA}</span>;
  if (view.kind === "was") {
    return (
      <span className="text-muted">
        {view.text} <span className="sr-only">{baseline}</span>
      </span>
    );
  }
  const color = view.tone === "good" ? "text-ok" : view.tone === "bad" ? "text-brand-strong" : "text-muted";
  const Icon = view.direction === "up" ? ArrowUpIcon : view.direction === "down" ? ArrowDownIcon : null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      <span className={`inline-flex items-center gap-0.5 font-medium whitespace-nowrap ${color}`}>
        {Icon ? <Icon size={12} strokeWidth={2.2} /> : null}
        <span className="sr-only">{view.direction === "up" ? "up" : view.direction === "down" ? "down" : "unchanged"}</span>
        {view.text}
      </span>
      <span className="whitespace-nowrap text-muted">vs {baseline}</span>
    </span>
  );
}

function Kpi({
  id,
  label,
  value,
  exact,
  hint,
  delta,
  baseline,
  spark,
  sub,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  exact?: string;
  hint: string;
  delta: DeltaView | null;
  baseline: string;
  spark?: { values: (number | null)[]; label: string } | null;
  sub?: string | null;
  className?: string;
}) {
  const empty = value === NO_DATA;
  return (
    <li className={`flex min-w-0 flex-col bg-paper p-4 sm:p-5 ${className}`} data-testid={`kpi-${id}`} title={hint}>
      <span className="truncate text-[0.8125rem] font-medium text-ink-2">{label}</span>
      <span
        data-part="value"
        className={`mt-2 font-serif text-[1.75rem] leading-none font-medium tracking-[-0.01em] tabular-nums ${empty ? "text-muted/60" : "text-ink"}`}
        title={exact}
        aria-label={empty ? `${label}: no data` : undefined}
      >
        {value}
      </span>
      <span data-part="delta" className="mt-2.5 min-h-[1.125rem] text-[0.75rem] leading-snug tabular-nums">
        {delta && delta.kind !== "none" ? <DeltaLine view={delta} baseline={baseline} /> : null}
      </span>
      {/* The sub line is reserved even when empty so tiles in a row line up. */}
      <span className="mt-1 min-h-[1.125rem] truncate text-[0.75rem] text-muted tabular-nums">{sub ?? ""}</span>
      <span className="mt-auto">{spark ? <Sparkline values={spark.values} label={spark.label} /> : null}</span>
    </li>
  );
}

function SourceNote({ name, result, retryHref, what }: { name: string; result: SourceResult<unknown>; retryHref: string; what: string }) {
  if (result.status === "ok") return null;
  if (result.status === "not_connected") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line bg-surface px-4 py-3 text-[0.8125rem] sm:px-5" data-testid={`note-${name}`}>
        <span className="text-ink-2">
          <span className="font-medium text-ink">{name} isn&apos;t connected.</span> Connect it to see {what}.
        </span>
        <Link href="/settings#connections" className="btn-link text-[0.8125rem]">
          Set up in Settings
          <ArrowRightIcon size={14} />
        </Link>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-brand-line bg-brand-soft px-4 py-3 text-[0.8125rem] sm:px-5"
      data-testid={`note-${name}`}
    >
      <span className="text-brand-strong">
        <span className="font-medium">Couldn&apos;t load {name}.</span> {result.message}
      </span>
      <a href={retryHref} className="btn-link text-[0.8125rem]">
        <RefreshIcon size={14} />
        Retry
      </a>
    </div>
  );
}

function GroupHeader({ name, status }: { name: string; status: SourceResult<unknown>["status"] }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 sm:px-5">
      <h3 className="text-[0.6875rem] font-semibold tracking-[0.14em] text-muted uppercase">{name}</h3>
      {status === "not_connected" ? (
        <span className="pill text-muted">Not connected</span>
      ) : status === "error" ? (
        <span className="pill border-brand-line text-brand-strong">Error</span>
      ) : null}
    </div>
  );
}

const fmtPrevMoney = (currency: string) => (n: number) => moneyCompact(n, currency);

export function retryHref(key: RangeKey) {
  return key === "30d" ? "/" : `/?range=${key}`;
}

export async function UpdatedPill({ range, today }: { range: RangeKey; today: string }) {
  const { shopify, meta } = await getPerformance(range, today);
  const times = [shopify, meta].flatMap((r) => (r.status === "ok" ? [r.fetchedAt] : []));
  if (times.length === 0) return null;
  const oldest = times.sort()[0];
  return (
    <span className="pill text-muted" title="Numbers refresh every 10 minutes" data-testid="updated-pill">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-ok" />
      Updated {clockTime(oldest)}
    </span>
  );
}

export async function Performance({ range: key, today }: { range: RangeKey; today: string }) {
  const { range, shopify, meta } = await getPerformance(key, today);
  const shop: ShopifyMetrics | null = shopify.status === "ok" ? shopify.data : null;
  const ads: MetaMetrics | null = meta.status === "ok" ? meta.data : null;
  const shopCur = shop ? summarizeShop(shop.current) : null;
  const shopPrev = shop ? summarizeShop(shop.previous) : null;
  const adCur = ads ? summarizeMeta(ads.current) : null;
  const adPrev = ads ? summarizeMeta(ads.previous) : null;
  const sc = shop?.currency ?? "USD";
  const mc = ads?.currency ?? "USD";
  const retry = retryHref(key);
  const baseline = range.baseline;
  const partial = range.partial;

  const d = (cur: number | null | undefined, prev: number | null | undefined, better: Better, formatPrev: (n: number) => string, extra: { tiny?: boolean; mode?: "pct" | "pts" } = {}) =>
    cur === undefined || prev === undefined ? null : computeDelta(cur, prev, { better, formatPrev, partial, ...extra });

  // Return per $1: Meta-attributed (ROAS) and blended (all Shopify sales / Meta spend). Never mixed.
  const roas = adCur?.roas ?? null;
  const sameCurrency = !shop || !ads || shop.currency === ads.currency;
  const blended = shopCur && adCur && sameCurrency ? blendedReturn(shopCur.sales, adCur.spend) : null;
  const blendedPrev = shopPrev && adPrev && sameCurrency ? blendedReturn(shopPrev.sales, adPrev.spend) : null;
  const meaningful = (adCur?.spend ?? 0) >= MEANINGFUL_SPEND;
  const goalTone = roas == null ? "none" : roas >= ROAS_TARGET ? "met" : meaningful ? "below" : "none";
  const max = bulletMax(roas, ROAS_TARGET);

  const daily = <T,>(days: T[] | undefined, f: (x: T) => number | null) => (days ? days.map(f) : null);
  const sparkFor = (values: (number | null)[] | null, label: string) => (values ? { values, label: `${label}, daily, ${range.days} days` } : null);

  const dates = (shop?.current ?? ads?.current ?? []).map((x) => x.date);
  const dateLabels = dates.map((x) => formatShortDate(x));

  return (
    <div className="space-y-6" data-testid="performance">
      {/* The answer: what $1 of ads returned, against the $6 goal. */}
      <section aria-labelledby="return-h" className="card overflow-hidden" data-testid="hero-return">
        <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-10 lg:p-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="return-h" className="text-[0.8125rem] font-medium text-ink-2">
                Every $1 in Meta ads returned
              </h2>
              <span
                className="text-[0.75rem] text-muted"
                title="Meta-attributed purchase value divided by Meta ad spend (ROAS). Goal: $6 back for every $1, the same as $30 in sales for every $5."
              >
                Meta-attributed
              </span>
            </div>
            <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span
                data-testid="hero-roas"
                className={`font-serif text-[3rem] leading-none font-medium tracking-[-0.02em] tabular-nums sm:text-[3.5rem] ${roas == null ? "text-muted/60" : "text-ink"}`}
                title={roas == null ? undefined : `ROAS ${multiple(roas)}`}
              >
                {roas == null ? NO_DATA : moneyCents(roas, mc)}
              </span>
              <span className="text-sm text-muted">
                goal <span className="font-medium text-ink tabular-nums">{moneyCents(ROAS_TARGET, mc).replace(".00", "")}</span>
              </span>
              {goalTone === "below" ? (
                <span className="pill border-warn-line bg-warn-soft text-warn" data-testid="goal-chip">
                  Below goal
                </span>
              ) : goalTone === "met" ? (
                <span className="pill border-ok-line bg-ok-soft text-ok" data-testid="goal-chip">
                  On goal
                </span>
              ) : null}
            </p>
            <div className="mt-5">
              <BulletBar value={roas} target={ROAS_TARGET} max={max} tone={goalTone} label="Return per $1 against the $6 goal" />
              <div className="relative mt-1.5 h-4 text-[0.6875rem] text-muted tabular-nums" aria-hidden>
                {roas != null ? <span className="absolute left-0">$0</span> : null}
                <span className="absolute -translate-x-1/2 font-medium text-ink" style={{ left: `${(ROAS_TARGET / max) * 100}%` }}>
                  $6 goal
                </span>
                {roas != null ? <span className="absolute right-0">${max}</span> : null}
              </div>
            </div>
            <p className="mt-4 text-[0.8125rem] text-muted tabular-nums" data-testid="hero-facts">
              {adCur ? (
                <>
                  <span className="text-ink" title={moneyExact(adCur.spend, mc)}>{moneyCompact(adCur.spend, mc)}</span> spent →{" "}
                  <span className="text-ink" title={moneyExact(adCur.purchaseValue, mc)}>{moneyCompact(adCur.purchaseValue, mc)}</span> in sales from ads
                </>
              ) : (
                "Needs Meta Ads"
              )}
            </p>
          </div>

          <div className="border-t border-line pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10" data-testid="hero-blended">
            <p
              className="text-[0.8125rem] font-medium text-ink-2"
              title="Blended: all Shopify total sales divided by Meta ad spend. Includes sales that ads did not drive, so it is always at least as high as a fair ROAS."
            >
              Blended
            </p>
            <p className="mt-3 flex items-baseline gap-2">
              <span
                data-part="value"
                className={`font-serif text-[2.25rem] leading-none font-medium tabular-nums ${blended == null ? "text-muted/60" : "text-ink"}`}
              >
                {blended == null ? NO_DATA : moneyCents(blended, sc)}
              </span>
              <span className="text-sm text-muted">per $1</span>
            </p>
            <p className="mt-2 text-[0.75rem] tabular-nums" data-part="delta">
              {blended != null ? (
                <DeltaLine
                  view={computeDelta(blended, blendedPrev, {
                    better: "higher",
                    formatPrev: (n) => moneyCents(n, sc),
                    tiny: (adPrev?.spend ?? 0) < TINY_BASE,
                    partial,
                  })}
                  baseline={baseline}
                />
              ) : (
                <span className="text-muted">{!shop ? "Needs Shopify" : !ads ? "Needs Meta Ads" : "No ad spend"}</span>
              )}
            </p>
            <p className="mt-4 text-[0.8125rem] text-muted tabular-nums">
              {shopCur && adCur ? (
                <>
                  <span className="text-ink">{moneyCompact(adCur.spend, mc)}</span> →{" "}
                  <span className="text-ink">{moneyCompact(shopCur.sales, sc)}</span> total sales
                </>
              ) : null}
            </p>
          </div>
        </div>
      </section>

      {/* KPI cards, grouped by source. */}
      <div className="grid gap-6 min-[100rem]:grid-cols-[4fr_3fr]">
        <section aria-label="Shopify" className="card overflow-hidden" data-testid="group-shopify">
          <GroupHeader name="Shopify" status={shopify.status} />
          <ul className="grid grid-cols-2 gap-px bg-line md:grid-cols-4">
            <Kpi
              id="total-sales"
              label="Total sales"
              value={moneyCompact(shopCur?.sales, sc)}
              exact={shopCur ? moneyExact(shopCur.sales, sc) : undefined}
              hint="Shopify total sales for the range"
              sub={shopCur ? `${countExact(shopCur.orders)} ${shopCur.orders === 1 ? "order" : "orders"}` : null}
              delta={d(shopCur?.sales, shopPrev?.sales, "higher", fmtPrevMoney(sc))}
              baseline={baseline}
              spark={sparkFor(daily(shop?.current, (x) => x.sales), "Total sales")}
            />
            <Kpi
              id="visitors"
              label="Visitors"
              value={countCompact(shopCur?.sessions)}
              exact={shopCur?.sessions != null ? `${countExact(shopCur.sessions)} sessions` : undefined}
              hint="Online store sessions (Shopify analytics)"
              delta={d(shopCur?.sessions, shopPrev?.sessions, "higher", countCompact)}
              baseline={baseline}
              spark={shop?.sessionsAvailable ? sparkFor(daily(shop.current, (x) => x.sessions), "Visitors") : null}
            />
            <Kpi
              id="conversion"
              label="Conversion rate"
              value={percent(shopCur?.conversion)}
              hint="Sessions that completed checkout, divided by all sessions"
              delta={d(shopCur?.conversion, shopPrev?.conversion, "higher", (n) => percent(n), {
                mode: "pts",
                tiny: (shopPrev?.sessions ?? 0) < TINY_BASE,
              })}
              baseline={baseline}
              spark={shop?.sessionsAvailable ? sparkFor(daily(shop.current, (x) => ratio(x.convertedSessions, x.sessions)), "Conversion rate") : null}
            />
            <Kpi
              id="abandoned"
              label="Abandoned carts"
              value={countCompact(shopCur?.abandoned)}
              hint="Checkouts started in the range and not completed. Lower is better."
              sub={shopCur ? `${moneyCompact(shopCur.abandonedValue, sc)} in carts${shop?.abandonedCapped ? "+" : ""}` : null}
              delta={d(shopCur?.abandoned, shopPrev?.abandoned, "lower", countCompact)}
              baseline={baseline}
              spark={sparkFor(daily(shop?.current, (x) => x.abandoned), "Abandoned carts")}
            />
          </ul>
          <SourceNote name="Shopify" result={shopify} retryHref={retry} what="sales, visitors and abandoned carts" />
        </section>

        <section aria-label="Meta Ads" className="card overflow-hidden" data-testid="group-meta">
          <GroupHeader name="Meta Ads" status={meta.status} />
          <ul className="grid grid-cols-2 gap-px bg-line md:grid-cols-3">
            <Kpi
              id="ad-spend"
              label="Ad spend"
              value={moneyCompact(adCur?.spend, mc)}
              exact={adCur ? moneyExact(adCur.spend, mc) : undefined}
              hint="Meta Ads spend for the range"
              delta={d(adCur?.spend, adPrev?.spend, "neutral", fmtPrevMoney(mc))}
              baseline={baseline}
              spark={sparkFor(daily(ads?.current, (x) => x.spend), "Ad spend")}
            />
            <Kpi
              id="cpc"
              label="CPC"
              value={adCur?.cpc != null ? moneyCents(adCur.cpc, mc) : NO_DATA}
              hint="Cost per link click: spend divided by link clicks. Lower is better."
              sub={adCur ? `${countExact(adCur.linkClicks)} link clicks` : null}
              delta={d(adCur?.cpc, adPrev?.cpc, "lower", (n) => moneyCents(n, mc), { tiny: (adPrev?.linkClicks ?? 0) < TINY_BASE })}
              baseline={baseline}
              spark={sparkFor(daily(ads?.current, (x) => ratio(x.spend, x.linkClicks)), "CPC")}
            />
            <Kpi
              id="roas"
              label="ROAS"
              value={multiple(adCur?.roas)}
              hint="Meta-attributed purchase value divided by spend"
              sub={adCur ? `${countExact(adCur.purchases)} ${adCur.purchases === 1 ? "purchase" : "purchases"}` : null}
              delta={d(adCur?.roas, adPrev?.roas, "higher", multiple, { tiny: (adPrev?.spend ?? 0) < TINY_BASE })}
              baseline={baseline}
              spark={sparkFor(daily(ads?.current, (x) => ratio(x.purchaseValue, x.spend)), "ROAS")}
              className="col-span-2 md:col-span-1"
            />
          </ul>
          <SourceNote name="Meta Ads" result={meta} retryHref={retry} what="spend, CPC, ROAS and your top ad" />
        </section>
      </div>

      {/* Trend and top ad. */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-labelledby="trend-h" className="card min-w-0 p-5 sm:p-6" data-testid="trend">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <h2 id="trend-h" className="text-[0.8125rem] font-medium text-ink-2">
              Sales vs ad spend, daily
            </h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[0.75rem] text-muted" aria-label="Legend">
              {shop ? (
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="h-0.5 w-4 rounded bg-ink" /> Sales
                </li>
              ) : null}
              {shop ? (
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="h-0 w-4 border-t-[1.5px] border-dashed border-muted/60" /> Sales, {baseline}
                </li>
              ) : null}
              {ads ? (
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="h-0.5 w-4 rounded bg-ch-social-ads" /> Ad spend
                </li>
              ) : null}
            </ul>
          </div>
          <TrendBody range={range} shop={shop} ads={ads} dates={dates} dateLabels={dateLabels} currency={sc} />
        </section>

        <TopAdCard meta={meta} ads={ads} />
      </div>
    </div>
  );
}

function TrendBody({
  range,
  shop,
  ads,
  dates,
  dateLabels,
  currency,
}: {
  range: DateRange;
  shop: ShopifyMetrics | null;
  ads: MetaMetrics | null;
  dates: string[];
  dateLabels: string[];
  currency: string;
}) {
  if (!shop && !ads) {
    return <p className="flex h-52 items-center justify-center rounded-md border border-dashed border-line-strong text-sm text-muted">Needs Shopify or Meta Ads</p>;
  }
  if (dates.length < 2) {
    return (
      <p className="flex h-52 items-center justify-center rounded-md border border-dashed border-line-strong text-sm text-muted">
        Pick 7 days or more for a daily trend
      </p>
    );
  }
  const series = [
    ...(shop ? [{ label: `Sales, ${range.baseline}`, values: shop.previous.map((x) => x.sales), colorClass: "text-muted/50", dashed: true }] : []),
    ...(ads ? [{ label: "Ad spend", values: ads.current.map((x) => x.spend), colorClass: "text-ch-social-ads" }] : []),
    ...(shop ? [{ label: "Sales", values: shop.current.map((x) => x.sales), colorClass: "text-ink" }] : []),
  ];
  return (
    <TrendChart
      dates={dates}
      dateLabels={dateLabels}
      series={series}
      formatValue={(n) => moneyExact(n, currency)}
      formatAxis={(n) => moneyCompact(n, currency)}
      label={`Daily sales and ad spend from ${dateLabels[0]} to ${dateLabels[dateLabels.length - 1]}`}
    />
  );
}

function TopAdCard({ meta, ads }: { meta: SourceResult<MetaMetrics>; ads: MetaMetrics | null }) {
  const ad = ads?.topAd ?? null;
  const c = ads?.currency ?? "USD";
  return (
    <section aria-labelledby="topad-h" className="card flex min-w-0 flex-col p-5 sm:p-6" data-testid="top-ad">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 id="topad-h" className="text-[0.8125rem] font-medium text-ink-2">
          Top performing ad
        </h2>
        <span className="text-[0.75rem] text-muted" title="Most Meta-attributed sales in the range, ties broken by ROAS. Ads need real spend to count.">
          by sales
        </span>
      </div>
      {meta.status !== "ok" ? (
        <p className="flex flex-1 items-center justify-center rounded-md border border-dashed border-line-strong px-4 py-10 text-center text-sm text-muted">
          {meta.status === "not_connected" ? "Needs Meta Ads" : "Unavailable"}
        </p>
      ) : !ad ? (
        <p className="flex flex-1 items-center justify-center rounded-md border border-dashed border-line-strong px-4 py-10 text-center text-sm text-muted" data-testid="top-ad-empty">
          No ad with {moneyCompact(ads?.minSpend ?? 0, c)}+ spend made a sale in this range
        </p>
      ) : (
        <div className="flex flex-1 flex-col">
          <div className="flex gap-4">
            <div className="h-24 w-24 shrink-0 overflow-hidden rounded-md border border-line bg-surface sm:h-28 sm:w-28">
              {ad.thumbnailUrl ? (
                // Meta's CDN serves signed, short-lived image URLs; next/image would need every CDN host allow-listed.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={ad.thumbnailUrl} alt={`Preview of ${ad.name}`} width={112} height={112} className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-[0.6875rem] text-muted">No preview</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="line-clamp-2 font-medium text-ink" data-testid="top-ad-name" title={ad.name}>
                {ad.name}
              </p>
              <p className="mt-1 text-[0.8125rem] text-muted tabular-nums">
                <span className="text-ink" title={moneyExact(ad.purchaseValue, c)}>{moneyCompact(ad.purchaseValue, c)}</span> sales ·{" "}
                {countExact(ad.purchases)} {ad.purchases === 1 ? "purchase" : "purchases"}
              </p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-3 divide-x divide-line rounded-md border border-line text-center" data-testid="top-ad-stats">
            <div className="px-2 py-2.5">
              <dt className="text-[0.6875rem] text-muted">Spend</dt>
              <dd className="mt-0.5 font-medium tabular-nums" title={moneyExact(ad.spend, c)}>{moneyCompact(ad.spend, c)}</dd>
            </div>
            <div className="px-2 py-2.5">
              <dt className="text-[0.6875rem] text-muted">ROAS</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{multiple(ad.roas)}</dd>
            </div>
            <div className="px-2 py-2.5">
              <dt className="text-[0.6875rem] text-muted">CPC</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{ad.cpc == null ? NO_DATA : moneyCents(ad.cpc, c)}</dd>
            </div>
          </dl>
          <a href={ad.managerUrl} target="_blank" rel="noopener noreferrer" className="btn-dark mt-5 w-full" data-testid="top-ad-open">
            Open in Ads Manager
            <ArrowRightIcon size={16} />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      )}
    </section>
  );
}

/** Skeleton with the final layout's shape, shown while the numbers stream in. */
export function PerformanceSkeleton() {
  const block = "animate-pulse rounded bg-surface-2";
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading performance numbers" data-testid="performance-loading">
      <div className="card p-5 sm:p-6 lg:p-8">
        <div className={`${block} h-4 w-56`} />
        <div className={`${block} mt-4 h-12 w-40`} />
        <div className={`${block} mt-6 h-6 w-full`} />
      </div>
      <div className="grid gap-6 min-[100rem]:grid-cols-[4fr_3fr]">
        {[4, 3].map((n) => (
          <div key={n} className="card overflow-hidden">
            <div className="h-10 border-b border-line" />
            <div className={`grid grid-cols-2 gap-px bg-line ${n === 4 ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
              {Array.from({ length: n }, (_, i) => (
                <div key={i} className="h-36 bg-paper p-5">
                  <div className={`${block} h-3 w-20`} />
                  <div className={`${block} mt-3 h-7 w-24`} />
                  <div className={`${block} mt-6 h-6 w-full`} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className={`card h-72`} />
        <div className={`card h-72`} />
      </div>
    </div>
  );
}
