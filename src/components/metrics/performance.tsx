/**
 * Home performance section. The screen's one question: is our ad money turning into sales, and what is
 * driving it? Order: the answer (return per $1 against the $6 goal) → KPI tiles by source → daily trend and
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
  summarizeMeta,
  summarizeShop,
  type Better,
  type DeltaView,
} from "@/lib/metrics/calc";
import { NO_DATA, countCompact, moneyAxis, countExact, moneyCents, moneyCompact, moneyExact, multiple, percent } from "@/lib/metrics/format";
import { alignTo, bucketDates, chartBuckets, ratioBy, sumBy, type Bucket } from "@/lib/metrics/buckets";
import { getPerformance } from "@/lib/metrics/load";
import { clockTime, hrefFor } from "@/lib/metrics/range";
import type { Comparison, DateRange, MetaMetrics, ShopifyMetrics, SourceResult } from "@/lib/metrics/types";
import { formatShortDate } from "@/lib/format";
import { Gauge, Sparkline, TrendChart } from "./charts";

/** Spend below this is too little to call a missed goal a problem. */
const MEANINGFUL_SPEND = 50;

type Tone = "good" | "bad" | "neutral";

function deltaTone(view: DeltaView | null): Tone {
  if (!view || (view.kind !== "pct" && view.kind !== "pts")) return "neutral";
  return view.tone === "good" ? "good" : view.tone === "bad" ? "bad" : "neutral";
}

function DeltaLine({ view, baseline }: { view: DeltaView; baseline: string }) {
  if (view.kind === "none") return <span className="text-muted">{NO_DATA}</span>;
  if (view.kind === "was") {
    return (
      <span className="text-muted" data-tone="neutral">
        {view.text} <span className="sr-only">{baseline}</span>
      </span>
    );
  }
  const Icon = view.direction === "up" ? ArrowUpIcon : view.direction === "down" ? ArrowDownIcon : null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="chip" data-tone={deltaTone(view)}>
        {Icon ? <Icon size={13} strokeWidth={2.2} /> : null}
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
    <li
      className={`card flex min-w-0 flex-col overflow-hidden px-4 pt-4 transition-colors duration-200 hover:border-line-strong sm:px-5 sm:pt-5 ${className}`}
      data-testid={`kpi-${id}`}
      title={hint}
    >
      <span className="truncate text-[0.84375rem] font-medium text-fg-2">{label}</span>
      <span
        data-part="value"
        className={`num mt-3 text-[1.875rem] leading-none sm:text-[2.5rem] ${empty ? "text-muted" : "text-fg"}`}
        title={exact}
        aria-label={empty ? `${label}: no data` : undefined}
      >
        {value}
      </span>
      <span data-part="delta" className="mt-3 min-h-[22px] text-[0.78125rem] leading-snug tabular-nums">
        {delta && delta.kind !== "none" ? <DeltaLine view={delta} baseline={baseline} /> : null}
      </span>
      {/* The sub line is reserved even when empty so tiles in a row line up. */}
      <span className="mt-2 min-h-[1.25rem] truncate text-[0.8125rem] text-muted tabular-nums">{sub ?? ""}</span>
      <span className="-mx-4 mt-auto min-h-12 pt-3 sm:-mx-5 sm:min-h-14">
        {spark ? <Sparkline values={spark.values} label={spark.label} tone={deltaTone(delta) === "bad" ? "bad" : "neutral"} /> : null}
      </span>
    </li>
  );
}

function SourceNote({ name, result, retryHref, what }: { name: string; result: SourceResult<unknown>; retryHref: string; what: string }) {
  if (result.status === "ok") return null;
  if (result.status === "not_connected") {
    return (
      <div
        className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-line bg-panel px-4 py-3 text-[0.84375rem] sm:px-5"
        data-testid={`note-${name}`}
      >
        <span className="text-fg-2">
          <span className="font-semibold text-fg">{name} isn&apos;t connected.</span> Connect it to see {what}.
        </span>
        <Link href="/settings#connections" className="link-arrow">
          Set up in Settings
          <ArrowRightIcon size={15} />
        </Link>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-bad-line bg-bad-wash px-4 py-3 text-[0.84375rem] sm:px-5"
      data-testid={`note-${name}`}
    >
      <span className="text-fg-2">
        <span className="font-semibold text-bad">Couldn&apos;t load {name}.</span> {result.message}
      </span>
      <a href={retryHref} className="link-arrow">
        <RefreshIcon size={15} />
        Retry
      </a>
    </div>
  );
}

function GroupHeader({ name, letter, status, meta }: { name: string; letter: string; status: SourceResult<unknown>["status"]; meta: string }) {
  return (
    <div className="mb-3.5 flex min-h-7 items-center justify-between gap-3 px-0.5">
      <h3 className="flex items-center gap-2.5 text-[0.8125rem] font-semibold tracking-[0.12em] text-fg-2 uppercase">
        <span
          aria-hidden
          className="grid h-[22px] w-[22px] place-items-center rounded-[7px] border border-line bg-panel-2 text-[0.625rem] font-bold tracking-normal text-fg"
        >
          {letter}
        </span>
        {name}
        {status === "not_connected" ? (
          <span className="pill tracking-normal text-muted normal-case">Not connected</span>
        ) : status === "error" ? (
          <span className="pill border-bad-line bg-bad-wash tracking-normal text-bad normal-case">Error</span>
        ) : null}
      </h3>
      {status === "ok" ? <span className="hidden text-[0.78125rem] text-muted sm:block">{meta}</span> : null}
    </div>
  );
}

const fmtPrevMoney = (currency: string) => (n: number) => moneyCompact(n, currency);

/** What Home is showing: the range key ("30d" or "YYYY-MM-DD_YYYY-MM-DD"), the comparison and today. */
export interface PerformanceProps {
  rangeKey: string;
  compare: Comparison;
  today: string;
}

export async function UpdatedPill({ rangeKey, compare, today }: PerformanceProps) {
  const { shopify, meta } = await getPerformance(rangeKey, compare, today);
  const times = [shopify, meta].flatMap((r) => (r.status === "ok" ? [r.fetchedAt] : []));
  if (times.length === 0) return null;
  const oldest = times.sort()[0];
  return (
    <span className="inline-flex items-center gap-2 text-[0.78125rem] whitespace-nowrap text-fg-2" title="Numbers refresh every 10 minutes" data-testid="updated-pill">
      <span aria-hidden className="live-dot" />
      Updated {clockTime(oldest)}
    </span>
  );
}

/** "$4.36" as a big figure with the currency symbol raised; anything else is shown as is. */
function MegaFigure({ text }: { text: string }) {
  const m = /^([^\d\s.,-]+)(\d.*)$/.exec(text);
  if (!m) return <span className="text-muted">{text}</span>;
  return (
    <>
      <sup className="relative top-[0.16em] mr-[0.06em] align-top text-[0.45em] font-semibold tracking-normal text-fg-2">{m[1]}</sup>
      {m[2]}
    </>
  );
}

export async function Performance({ rangeKey, compare, today }: PerformanceProps) {
  const { range, shopify, meta } = await getPerformance(rangeKey, compare, today);
  const shop: ShopifyMetrics | null = shopify.status === "ok" ? shopify.data : null;
  const ads: MetaMetrics | null = meta.status === "ok" ? meta.data : null;
  const shopCur = shop ? summarizeShop(shop.current) : null;
  const shopPrev = shop ? summarizeShop(shop.previous) : null;
  const adCur = ads ? summarizeMeta(ads.current) : null;
  const adPrev = ads ? summarizeMeta(ads.previous) : null;
  const sc = shop?.currency ?? "USD";
  const mc = ads?.currency ?? "USD";
  const retry = hrefFor(range);
  const baseline = range.baseline;
  const partial = range.partial;
  const comparing = range.compare !== "none";
  const periodMeta = comparing ? `${range.label} vs ${baseline}` : range.label;

  // With no comparison there are no deltas at all.
  const d = (cur: number | null | undefined, prev: number | null | undefined, better: Better, formatPrev: (n: number) => string, extra: { tiny?: boolean; mode?: "pct" | "pts" } = {}) =>
    !comparing || cur === undefined || prev === undefined ? null : computeDelta(cur, prev, { better, formatPrev, partial, ...extra });

  // Return per $1: Meta-attributed (ROAS) and blended (all Shopify sales / Meta spend). Never mixed.
  const roas = adCur?.roas ?? null;
  const sameCurrency = !shop || !ads || shop.currency === ads.currency;
  const blended = shopCur && adCur && sameCurrency ? blendedReturn(shopCur.sales, adCur.spend) : null;
  const blendedPrev = shopPrev && adPrev && sameCurrency ? blendedReturn(shopPrev.sales, adPrev.spend) : null;
  const meaningful = (adCur?.spend ?? 0) >= MEANINGFUL_SPEND;
  const goalTone = roas == null ? "none" : roas >= ROAS_TARGET ? "met" : meaningful ? "below" : "none";
  const max = bulletMax(roas, ROAS_TARGET);
  const goalText = moneyCents(ROAS_TARGET, mc);

  // Daily points, or weekly on long ranges. Sums and ratios are per bucket; the tiles' totals use every day.
  const days = (shop?.current ?? ads?.current ?? []).map((x) => x.date);
  const buckets = chartBuckets(bucketDates(days, range.granularity));
  const leftOut = buckets.length ? buckets[0].from : 0;
  const per = range.granularity === "week" ? "weekly" : "daily";
  const total = <T,>(rows: T[] | undefined, f: (x: T) => number | null) => (rows ? sumBy(rows.map(f), buckets) : null);
  const rate = <T,>(rows: T[] | undefined, top: (x: T) => number | null, bottom: (x: T) => number | null) =>
    rows ? ratioBy(rows.map(top), rows.map(bottom), buckets) : null;
  const sparkFor = (values: (number | null)[] | null, label: string) => (values ? { values, label: `${label}, ${per}, ${range.days} days` } : null);
  const abandonedError = shop?.abandonedError ?? null;
  const abandonedDelta = d(shopCur?.abandoned, shopPrev?.abandoned, "lower", countCompact);

  return (
    <div className="space-y-10" data-testid="performance">
      {/* The answer: what $1 of ads returned, against the $6 goal. */}
      <section
        aria-labelledby="return-h"
        className="card grid overflow-hidden md:grid-cols-2 xl:grid-cols-[1.25fr_1fr_0.85fr]"
        data-testid="hero-return"
      >
        <div className="min-w-0 p-5 sm:p-7 lg:p-8">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="return-h" className="panel-title">
              Every $1 in Meta ads returned
            </h2>
            <span
              className="eyebrow text-[0.65625rem]"
              title="Meta-attributed purchase value divided by Meta ad spend (ROAS). Goal: $6 back for every $1, the same as $30 in sales for every $5."
            >
              Meta-attributed
            </span>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-3">
            <span
              data-testid="hero-roas"
              className={`text-[4.5rem] leading-[0.9] font-[650] tracking-[-0.055em] tabular-nums sm:text-[5.75rem] lg:text-[6.5rem] ${
                roas == null ? "text-muted" : "bg-gradient-to-b from-fg from-30% to-fg-2 bg-clip-text text-transparent"
              }`}
              title={roas == null ? undefined : `ROAS ${multiple(roas)}`}
            >
              {roas == null ? NO_DATA : <MegaFigure text={moneyCents(roas, mc)} />}
            </span>
            <span className="flex flex-col items-start gap-2 pb-1.5">
              {goalTone === "below" ? (
                <span className="chip" data-tone="warn" data-testid="goal-chip">
                  Below goal
                </span>
              ) : goalTone === "met" ? (
                <span className="chip" data-tone="good" data-testid="goal-chip">
                  On goal
                </span>
              ) : null}
              <span className="text-sm text-fg-2">
                goal <span className="font-semibold text-fg tabular-nums">{goalText}</span>
              </span>
            </span>
          </div>
          <p className="mt-6 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-fg-2 tabular-nums" data-testid="hero-facts">
            {adCur ? (
              <>
                <span>
                  <span className="font-semibold text-fg" title={moneyExact(adCur.spend, mc)}>
                    {moneyCompact(adCur.spend, mc)}
                  </span>{" "}
                  spent
                </span>
                <ArrowRightIcon size={15} className="text-faint" />
                <span>
                  <span className="font-semibold text-fg" title={moneyExact(adCur.purchaseValue, mc)}>
                    {moneyCompact(adCur.purchaseValue, mc)}
                  </span>{" "}
                  in sales from ads
                </span>
              </>
            ) : (
              <span className="text-muted">Needs Meta Ads</span>
            )}
          </p>
        </div>

        <div className="flex items-center justify-center border-t border-line px-6 pt-6 pb-4 md:border-t-0 md:border-l">
          <Gauge
            value={roas}
            target={ROAS_TARGET}
            max={max}
            tone={goalTone}
            label="Return per $1 against the $6 goal"
            formatValue={(n) => moneyCents(n, mc)}
            formatGap={(n) => `${n < 0 ? "−" : "+"}${moneyCents(Math.abs(n), mc)}`}
          />
        </div>

        <div
          className="flex flex-col border-t border-line bg-gradient-to-b from-panel to-transparent p-5 sm:p-7 md:col-span-2 xl:col-span-1 xl:border-t-0 xl:border-l lg:p-8"
          data-testid="hero-blended"
        >
          <p
            className="panel-title"
            title="Blended: all Shopify total sales divided by Meta ad spend. Includes sales that ads did not drive, so it is always at least as high as a fair ROAS."
          >
            Blended return
          </p>
          <p className="mt-4 flex items-baseline gap-2">
            <span
              data-part="value"
              className={`num text-[2.75rem] leading-none sm:text-[3.25rem] ${blended == null ? "text-muted" : "text-fg"}`}
            >
              {blended == null ? NO_DATA : moneyCents(blended, sc)}
            </span>
            <span className="text-[0.9375rem] font-medium text-muted">per $1</span>
          </p>
          <p className="mt-3 text-[0.78125rem] tabular-nums" data-part="delta">
            {blended != null && !comparing ? null : blended != null ? (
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
          {shopCur && adCur ? (
            <p className="mt-auto flex flex-wrap items-center gap-x-2 border-t border-line pt-4 text-[0.84375rem] text-fg-2 tabular-nums max-xl:mt-5">
              <span>
                <span className="font-semibold text-fg">{moneyCompact(adCur.spend, mc)}</span> ad spend
              </span>
              <ArrowRightIcon size={14} className="text-faint" />
              <span>
                <span className="font-semibold text-fg">{moneyCompact(shopCur.sales, sc)}</span> total sales
              </span>
            </p>
          ) : null}
        </div>
      </section>

      {/* KPI tiles, grouped by source. */}
      <section aria-label="Shopify" data-testid="group-shopify">
        <GroupHeader name="Shopify" letter="S" status={shopify.status} meta={periodMeta} />
        <ul className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-4">
          <Kpi
            id="total-sales"
            label="Total sales"
            value={moneyCompact(shopCur?.sales, sc)}
            exact={shopCur ? moneyExact(shopCur.sales, sc) : undefined}
            hint="Shopify total sales for the range"
            sub={shopCur ? `${countExact(shopCur.orders)} ${shopCur.orders === 1 ? "order" : "orders"}` : null}
            delta={d(shopCur?.sales, shopPrev?.sales, "higher", fmtPrevMoney(sc))}
            baseline={baseline}
            spark={sparkFor(total(shop?.current, (x) => x.sales), "Total sales")}
          />
          <Kpi
            id="visitors"
            label="Visitors"
            value={countCompact(shopCur?.sessions)}
            exact={shopCur?.sessions != null ? `${countExact(shopCur.sessions)} sessions` : undefined}
            hint="Online store sessions (Shopify analytics)"
            delta={d(shopCur?.sessions, shopPrev?.sessions, "higher", countCompact)}
            baseline={baseline}
            spark={shop?.sessionsAvailable ? sparkFor(total(shop.current, (x) => x.sessions), "Visitors") : null}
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
            spark={
              shop?.sessionsAvailable ? sparkFor(rate(shop.current, (x) => x.convertedSessions, (x) => x.sessions), "Conversion rate") : null
            }
          />
          <Kpi
            id="abandoned"
            label="Abandoned carts"
            value={abandonedError ? NO_DATA : countCompact(shopCur?.abandoned)}
            hint={abandonedError ? abandonedError.message : "Checkouts started in the range and not completed. Lower is better."}
            sub={
              abandonedError
                ? abandonedError.short
                : shopCur
                  ? `${moneyCompact(shopCur.abandonedValue, sc)} in carts${shop?.abandonedCapped ? "+" : ""}`
                  : null
            }
            delta={abandonedError ? null : abandonedDelta}
            baseline={baseline}
            spark={abandonedError ? null : sparkFor(total(shop?.current, (x) => x.abandoned), "Abandoned carts")}
          />
        </ul>
        <SourceNote name="Shopify" result={shopify} retryHref={retry} what="sales, visitors and abandoned carts" />
        {abandonedError ? (
          <p className="mt-3 rounded-lg border border-warn-line bg-warn-wash px-4 py-3 text-[0.84375rem] text-fg-2 sm:px-5" data-testid="note-abandoned">
            <span className="font-semibold text-warn">Abandoned carts unavailable.</span> {abandonedError.message}
          </p>
        ) : null}
      </section>

      <section aria-label="Meta Ads" data-testid="group-meta">
        <GroupHeader name="Meta Ads" letter="M" status={meta.status} meta={periodMeta} />
        <ul className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3">
          <Kpi
            id="ad-spend"
            label="Ad spend"
            value={moneyCompact(adCur?.spend, mc)}
            exact={adCur ? moneyExact(adCur.spend, mc) : undefined}
            hint="Meta Ads spend for the range"
            delta={d(adCur?.spend, adPrev?.spend, "neutral", fmtPrevMoney(mc))}
            baseline={baseline}
            spark={sparkFor(total(ads?.current, (x) => x.spend), "Ad spend")}
          />
          <Kpi
            id="cpc"
            label="Cost per click"
            value={adCur?.cpc != null ? moneyCents(adCur.cpc, mc) : NO_DATA}
            hint="Cost per link click: spend divided by link clicks. Lower is better."
            sub={adCur ? `${countExact(adCur.linkClicks)} link clicks` : null}
            delta={d(adCur?.cpc, adPrev?.cpc, "lower", (n) => moneyCents(n, mc), { tiny: (adPrev?.linkClicks ?? 0) < TINY_BASE })}
            baseline={baseline}
            spark={sparkFor(rate(ads?.current, (x) => x.spend, (x) => x.linkClicks), "Cost per click")}
          />
          <Kpi
            id="roas"
            label="ROAS"
            value={multiple(adCur?.roas)}
            hint="Meta-attributed purchase value divided by spend"
            sub={adCur ? `${countExact(adCur.purchases)} ${adCur.purchases === 1 ? "purchase" : "purchases"}` : null}
            delta={d(adCur?.roas, adPrev?.roas, "higher", multiple, { tiny: (adPrev?.spend ?? 0) < TINY_BASE })}
            baseline={baseline}
            spark={sparkFor(rate(ads?.current, (x) => x.purchaseValue, (x) => x.spend), "ROAS")}
            className="col-span-2 md:col-span-1"
          />
        </ul>
        <SourceNote name="Meta Ads" result={meta} retryHref={retry} what="spend, CPC, ROAS and your top ad" />
      </section>

      {/* Trend and top ad. */}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:gap-4">
        <section aria-labelledby="trend-h" className="card min-w-0 p-5 sm:p-6" data-testid="trend">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div>
              <h2 id="trend-h" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-fg">
                Sales vs ad spend
              </h2>
              <p className="mt-1 text-[0.78125rem] text-muted tabular-nums" data-testid="trend-granularity">
                {range.granularity === "week" ? "Weekly" : "Daily"}
                {range.days > 1 ? ` · ${formatShortDate(buckets[0]?.start ?? range.start)} to ${formatShortDate(range.end)}` : ""}
                {leftOut ? ` · the first ${leftOut === 1 ? "day is" : `${leftOut} days are`} in the totals, not the chart` : ""}
              </p>
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[0.78125rem] text-fg-2" aria-label="Legend">
              {shop ? (
                <li className="flex items-center gap-2">
                  <span aria-hidden className="h-[3px] w-4 rounded-full bg-chart-sales shadow-[0_0_8px_var(--brand-glow)]" /> Sales
                </li>
              ) : null}
              {shop && comparing ? (
                <li className="flex items-center gap-2">
                  <span aria-hidden className="h-0 w-4 border-t-2 border-dashed border-chart-prior" /> Sales, {baseline}
                </li>
              ) : null}
              {ads ? (
                <li className="flex items-center gap-2">
                  <span aria-hidden className="h-2.5 w-2 rounded-[2px] bg-chart-spend" /> Ad spend
                </li>
              ) : null}
            </ul>
          </div>
          <TrendBody range={range} shop={shop} ads={ads} buckets={buckets} currency={sc} />
        </section>

        <TopAdCard meta={meta} ads={ads} />
      </div>
    </div>
  );
}

/** "Nov 3" for a day, "Nov 3 to Nov 9" for a week (with the day count when a week is short). */
function bucketLabel(b: Bucket) {
  if (b.start === b.end) return formatShortDate(b.start);
  const n = b.to - b.from;
  return `${formatShortDate(b.start)} to ${formatShortDate(b.end)}${n < 7 ? ` (${n} days)` : ""}`;
}

function TrendBody({
  range,
  shop,
  ads,
  buckets,
  currency,
}: {
  range: DateRange;
  shop: ShopifyMetrics | null;
  ads: MetaMetrics | null;
  buckets: Bucket[];
  currency: string;
}) {
  const box = "flex h-56 items-center justify-center rounded-lg border border-dashed border-line-strong px-4 text-center text-sm text-muted sm:h-72";
  if (!shop && !ads) {
    return <p className={box}>Needs Shopify or Meta Ads</p>;
  }
  if (buckets.length < 2) {
    return <p className={box}>Pick 7 days or more for a daily trend</p>;
  }
  const n = buckets.length;
  // The comparison period is grouped the same way from its own days, then lined up point by point.
  const prior = shop && range.compare !== "none" ? alignTo(sumBy(shop.previous.map((x) => x.sales), chartBuckets(bucketDates(shop.previous.map((x) => x.date), range.granularity))), n) : null;
  const series = [
    ...(ads ? [{ label: "Ad spend", values: sumBy(ads.current.map((x) => x.spend), buckets), kind: "bars" as const }] : []),
    ...(prior ? [{ label: `Sales, ${range.baseline}`, values: prior, kind: "dashed" as const }] : []),
    ...(shop ? [{ label: "Sales", values: sumBy(shop.current.map((x) => x.sales), buckets), kind: "line" as const }] : []),
  ];
  const per = range.granularity === "week" ? "Weekly" : "Daily";
  const from = formatShortDate(buckets[0].start);
  const to = formatShortDate(range.end);
  return (
    <TrendChart
      dates={buckets.map((b) => b.start)}
      dateLabels={buckets.map((b) => formatShortDate(b.start))}
      rowLabels={buckets.map(bucketLabel)}
      series={series}
      formatValue={(v) => moneyExact(v, currency)}
      formatAxis={(v, decimals) => moneyAxis(v, currency, decimals)}
      label={`${per} sales and ad spend from ${from} to ${to}`}
    />
  );
}

function TopAdCard({ meta, ads }: { meta: SourceResult<MetaMetrics>; ads: MetaMetrics | null }) {
  const ad = ads?.topAd ?? null;
  const c = ads?.currency ?? "USD";
  const box = "flex flex-1 items-center justify-center rounded-lg border border-dashed border-line-strong px-4 py-10 text-center text-sm text-muted";
  return (
    <section aria-labelledby="topad-h" className="card flex min-w-0 flex-col p-5 sm:p-6" data-testid="top-ad">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 id="topad-h" className="panel-title">
          Top performing ad
        </h2>
        <span className="pill min-h-6 text-[0.75rem]" title="Most Meta-attributed sales in the range, ties broken by ROAS. Ads need real spend to count.">
          by sales
        </span>
      </div>
      {meta.status !== "ok" ? (
        <p className={box}>{meta.status === "not_connected" ? "Needs Meta Ads" : "Unavailable"}</p>
      ) : !ad ? (
        <p className={box} data-testid="top-ad-empty">
          No ad with {moneyCompact(ads?.minSpend ?? 0, c)}+ spend made a sale in this range
        </p>
      ) : (
        <div className="flex flex-1 flex-col gap-5">
          <div className="grid flex-1 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <div className="aspect-[4/5] overflow-hidden rounded-[14px] border border-line-strong bg-panel-2 shadow-[0_14px_30px_-12px_rgb(0_0_0/0.9)]">
              {ad.thumbnailUrl ? (
                // Meta's CDN serves signed, short-lived image URLs; next/image would need every CDN host allow-listed.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={ad.thumbnailUrl} alt={`Preview of ${ad.name}`} width={128} height={160} className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-[0.6875rem] text-muted">No preview</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="line-clamp-2 text-[1.0625rem] leading-snug font-semibold tracking-[-0.02em] text-fg" data-testid="top-ad-name" title={ad.name}>
                {ad.name}
              </p>
              <p className="mt-2 text-[0.8125rem] text-muted tabular-nums">
                <span className="num mr-1 text-[1.75rem] leading-none text-fg sm:text-[2rem]" title={moneyExact(ad.purchaseValue, c)}>
                  {moneyCompact(ad.purchaseValue, c)}
                </span>{" "}
                sales
              </p>
              <p className="mt-1 text-[0.8125rem] text-muted tabular-nums">
                {countExact(ad.purchases)} {ad.purchases === 1 ? "purchase" : "purchases"}
              </p>
            </div>
          </div>
          <dl className="well grid grid-cols-3 divide-x divide-line" data-testid="top-ad-stats">
            <div className="px-3.5 py-3">
              <dt className="text-[0.71875rem] tracking-[0.04em] text-muted">Spend</dt>
              <dd className="mt-0.5 text-[1.125rem] font-semibold tracking-[-0.02em] tabular-nums" title={moneyExact(ad.spend, c)}>
                {moneyCompact(ad.spend, c)}
              </dd>
            </div>
            <div className="px-3.5 py-3">
              <dt className="text-[0.71875rem] tracking-[0.04em] text-muted">ROAS</dt>
              <dd className="mt-0.5 text-[1.125rem] font-semibold tracking-[-0.02em] tabular-nums">{multiple(ad.roas)}</dd>
            </div>
            <div className="px-3.5 py-3">
              <dt className="text-[0.71875rem] tracking-[0.04em] text-muted">CPC</dt>
              <dd className="mt-0.5 text-[1.125rem] font-semibold tracking-[-0.02em] tabular-nums">{ad.cpc == null ? NO_DATA : moneyCents(ad.cpc, c)}</dd>
            </div>
          </dl>
          <a href={ad.managerUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary w-full" data-testid="top-ad-open">
            Open in Ads Manager
            <ArrowUpIcon size={16} className="rotate-45" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      )}
    </section>
  );
}

/** Skeleton with the final layout's shape, shown while the numbers stream in. */
export function PerformanceSkeleton() {
  const block = "animate-pulse rounded-md bg-panel-2";
  return (
    <div className="space-y-10" aria-busy="true" aria-label="Loading performance numbers" data-testid="performance-loading">
      <div className="card grid overflow-hidden md:grid-cols-2 xl:grid-cols-[1.25fr_1fr_0.85fr]">
        <div className="p-5 sm:p-7 lg:p-8">
          <div className={`${block} h-4 w-56`} />
          <div className={`${block} mt-5 h-20 w-60`} />
          <div className={`${block} mt-6 h-4 w-72 max-w-full`} />
        </div>
        <div className="flex items-center justify-center border-t border-line p-8 md:border-t-0 md:border-l">
          <div className="h-28 w-56 animate-pulse rounded-t-full border-[12px] border-b-0 border-panel-2" />
        </div>
        <div className="border-t border-line p-5 sm:p-7 md:col-span-2 xl:col-span-1 xl:border-t-0 xl:border-l lg:p-8">
          <div className={`${block} h-4 w-32`} />
          <div className={`${block} mt-5 h-12 w-40`} />
        </div>
      </div>
      {[4, 3].map((n) => (
        <div key={n}>
          <div className={`${block} mb-4 h-4 w-28`} />
          <div className={`grid grid-cols-2 gap-2.5 sm:gap-3 ${n === 4 ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
            {Array.from({ length: n }, (_, i) => (
              <div key={i} className="card h-48 p-5">
                <div className={`${block} h-3 w-20`} />
                <div className={`${block} mt-4 h-9 w-28`} />
                <div className={`${block} mt-4 h-5 w-24`} />
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:gap-4">
        <div className="card h-96" />
        <div className="card h-96" />
      </div>
    </div>
  );
}
