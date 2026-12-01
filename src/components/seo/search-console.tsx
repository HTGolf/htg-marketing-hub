/**
 * Google search results on the Search and AI page: the connection state, four totals against the previous
 * period, daily clicks and impressions, and the top queries and pages. Every problem (missing variables, a bad
 * key, the API switched off, the service account not added to the property…) is one calm panel with the next
 * step. Colours come from theme tokens only.
 */
import Link from "next/link";
import { refreshSearchConsole } from "@/app/(app)/seo/search/actions";
import { Sparkline, TrendChart } from "@/components/metrics/charts";
import { ArrowDownIcon, ArrowUpIcon, ExternalIcon, RefreshIcon } from "@/components/ui/icons";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatShortDate, formatTimestamp } from "@/lib/format";
import { computeDelta, type DeltaView } from "@/lib/metrics/calc";
import { NO_DATA, countCompact, countExact, percent } from "@/lib/metrics/format";
import { customLabel } from "@/lib/metrics/range";
import { GSC_ENV } from "@/lib/seo/gsc-auth";
import { siteUrlKind, type GscContext, type GscProblem } from "@/lib/seo/gsc-errors";
import {
  GSC_RANGE_KEYS,
  GSC_RANGE_LABEL,
  GSC_TOP_ROWS,
  PERMISSION_LABEL,
  formatPosition,
  gscRangeHref,
  positionChange,
  shortPage,
  summarizeDays,
  type GscRangeKey,
  type GscTopRow,
} from "@/lib/seo/gsc-data";
import type { FixAccess } from "@/lib/seo/fix-targets";
import { opportunitiesFrom } from "@/lib/seo/opportunities-load";
import type { GscData } from "@/lib/seo/search-console";
import { loadSearchConsole } from "@/lib/seo/search-console-load";
import type { Issue } from "@/lib/seo/types";
import { Opportunities } from "./opportunities";

export const EMPTY_MESSAGE =
  "Connected. Google has no search data for this property yet. That is expected before launch; numbers appear a few days after pages are indexed.";

type Tone = "good" | "bad" | "neutral";

function Change({ view, baseline }: { view: { text: string; direction: "up" | "down" | "flat"; tone: Tone; kind?: string } | null; baseline: string }) {
  if (!view || view.kind === "none") return <span className="text-muted">{NO_DATA}</span>;
  if (view.kind === "was") return <span className="text-muted">{view.text}</span>;
  const Icon = view.direction === "up" ? ArrowUpIcon : view.direction === "down" ? ArrowDownIcon : null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="chip" data-tone={view.tone}>
        {Icon ? <Icon size={13} strokeWidth={2.2} /> : null}
        <span className="sr-only">{view.direction === "up" ? "up" : view.direction === "down" ? "down" : "unchanged"}</span>
        {view.text}
      </span>
      <span className="whitespace-nowrap text-muted">vs {baseline}</span>
    </span>
  );
}

function Tile({
  id,
  label,
  value,
  hint,
  change,
  baseline,
  spark,
}: {
  id: string;
  label: string;
  value: string;
  hint: string;
  change: Parameters<typeof Change>[0]["view"];
  baseline: string;
  spark: (number | null)[];
}) {
  return (
    <li className="card flex min-w-0 flex-col overflow-hidden px-4 pt-4 sm:px-5 sm:pt-5" data-testid={`gsc-kpi-${id}`} title={hint}>
      <span className="truncate text-[0.84375rem] font-medium text-fg-2">{label}</span>
      <span data-part="value" className={`num mt-3 text-[1.875rem] leading-none sm:text-[2.25rem] ${value === NO_DATA ? "text-muted" : "text-fg"}`}>
        {value}
      </span>
      <span data-part="delta" className="mt-3 min-h-[22px] text-[0.78125rem] leading-snug tabular-nums">
        <Change view={change} baseline={baseline} />
      </span>
      <span className="-mx-4 mt-auto min-h-12 pt-3 sm:-mx-5">
        <Sparkline values={spark} label={`${label}, daily`} tone={change?.tone === "bad" ? "bad" : "neutral"} />
      </span>
    </li>
  );
}

function RangeLinks({ current }: { current: GscRangeKey }) {
  return (
    <nav aria-label="Search results range" className="seg" data-testid="gsc-range">
      {GSC_RANGE_KEYS.map((k) => (
        <Link key={k} href={gscRangeHref(k)} scroll={false} className="seg-item" aria-current={k === current ? "true" : undefined}>
          {GSC_RANGE_LABEL[k]}
        </Link>
      ))}
    </nav>
  );
}

function RefreshButton() {
  return (
    <form action={refreshSearchConsole}>
      <SubmitButton className="btn-ghost btn-sm" pendingText="Refreshing…">
        <RefreshIcon size={15} />
        Refresh
      </SubmitButton>
    </form>
  );
}

function ContextLines({ context }: { context: GscContext }) {
  if (!context.siteUrl && !context.clientEmail) return null;
  return (
    <dl className="mt-4 grid gap-1.5 text-[0.8125rem] sm:grid-cols-[auto_1fr] sm:gap-x-4" data-testid="gsc-context">
      {context.siteUrl ? (
        <>
          <dt className="text-muted">Property (GSC_SITE_URL)</dt>
          <dd className="min-w-0 break-all text-fg-2">
            <code className="font-mono">{context.siteUrl}</code>
            {context.siteUrl.startsWith("sc-domain:") || /^https?:\/\//i.test(context.siteUrl) ? (
              <span className="text-muted"> · {siteUrlKind(context.siteUrl) === "domain" ? "Domain property" : "URL-prefix property"}</span>
            ) : null}
          </dd>
        </>
      ) : null}
      {context.clientEmail ? (
        <>
          <dt className="text-muted">Service account (GSC_CLIENT_EMAIL)</dt>
          <dd className="min-w-0 break-all text-fg-2">
            <code className="font-mono select-all">{context.clientEmail}</code>
          </dd>
        </>
      ) : null}
    </dl>
  );
}

function ProblemPanel({ problem, context }: { problem: GscProblem; context: GscContext }) {
  const missing = problem.kind === "missing";
  return (
    <div
      className={`rounded-lg border px-4 py-4 sm:px-5 ${missing ? "border-line bg-panel" : "border-warn-line bg-warn-wash"}`}
      role={missing ? "status" : "alert"}
      data-testid="gsc-problem"
      data-kind={problem.kind}
    >
      <p className="text-[0.9375rem] font-semibold text-fg">{problem.title}</p>
      <p className="mt-1.5 text-[0.875rem] leading-relaxed text-fg-2">{problem.message}</p>
      {missing ? (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Variables">
          {GSC_ENV.map((n) => (
            <li key={n}>
              <code
                className={`rounded-[6px] border px-1.5 py-0.5 font-mono text-[0.75rem] ${
                  problem.missing?.includes(n) ? "border-warn-line bg-warn-wash text-fg" : "border-line bg-panel-2 text-muted"
                }`}
              >
                {n}
                {problem.missing?.includes(n) ? " (missing)" : " (set)"}
              </code>
            </li>
          ))}
        </ul>
      ) : null}
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-[0.84375rem] leading-relaxed text-fg-2">
        {problem.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {problem.link ? (
        <p className="mt-3">
          <a href={problem.link.href} target="_blank" rel="noopener noreferrer" className="link-arrow">
            {problem.link.label}
            <ExternalIcon size={14} />
          </a>
        </p>
      ) : null}
      <ContextLines context={context} />
    </div>
  );
}

function TopTable({ id, title, rows: all, kind }: { id: string; title: string; rows: GscTopRow[]; kind: "query" | "page" }) {
  const rows = all.slice(0, GSC_TOP_ROWS);
  return (
    <section className="card min-w-0 p-5 sm:p-6" aria-labelledby={`${id}-title`} data-testid={id}>
      <h3 id={`${id}-title`} className="panel-title">
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className="mt-3 text-[0.8125rem] text-muted">Nothing in this range.</p>
      ) : (
        <div className="-mx-5 mt-3 overflow-x-auto px-5 sm:-mx-6 sm:px-6">
          <table className="w-full min-w-[32rem] text-left text-[0.8125rem]">
            <thead className="text-muted">
              <tr className="border-b border-line">
                <th scope="col" className="py-2 pr-3 font-medium">
                  {kind === "query" ? "Query" : "Page"}
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  Clicks
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  Impressions
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  CTR
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Position
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-line last:border-0" data-testid={`${id}-row`}>
                  <td className="max-w-[18rem] py-2 pr-3">
                    {kind === "page" && /^https?:\/\//.test(r.key) ? (
                      <a href={r.key} target="_blank" rel="noopener noreferrer" className="block truncate text-fg-2 hover:text-fg" title={r.key}>
                        {shortPage(r.key)}
                      </a>
                    ) : (
                      <span className="block truncate text-fg" title={r.key}>
                        {r.key}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right text-fg">{countExact(r.clicks)}</td>
                  <td className="py-2 pr-3 text-right text-fg-2">{countExact(r.impressions)}</td>
                  <td className="py-2 pr-3 text-right text-fg-2">{percent(r.ctr)}</td>
                  <td className="py-2 text-right text-fg-2">{formatPosition(r.position)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Results({ data }: { data: GscData }) {
  const cur = summarizeDays(data.current);
  const prev = summarizeDays(data.previous);
  const baseline = `prior ${data.range.days}d`;
  const pctDelta = (c: number, p: number): DeltaView => computeDelta(c, p, { better: "higher", formatPrev: countCompact });
  const ctrDelta = computeDelta(cur.ctr, prev.ctr, { better: "higher", mode: "pts", formatPrev: (n) => percent(n), tiny: prev.impressions < 5 });
  const dates = data.current.map((d) => d.date);
  const labels = dates.map((d) => formatShortDate(d));
  const count = (n: number | null) => (n == null ? NO_DATA : countExact(Math.round(n)));
  const axis = (n: number) => countCompact(n);

  return (
    <div className="space-y-6">
      <ul className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-4" aria-label="Search totals">
        <Tile
          id="clicks"
          label="Clicks"
          value={countCompact(cur.clicks)}
          hint="Clicks from Google Search to the site"
          change={pctDelta(cur.clicks, prev.clicks)}
          baseline={baseline}
          spark={data.current.map((d) => d.clicks)}
        />
        <Tile
          id="impressions"
          label="Impressions"
          value={countCompact(cur.impressions)}
          hint="Times a page from the site appeared in Google results"
          change={pctDelta(cur.impressions, prev.impressions)}
          baseline={baseline}
          spark={data.current.map((d) => d.impressions)}
        />
        <Tile
          id="ctr"
          label="Click-through rate"
          value={percent(cur.ctr)}
          hint="Clicks divided by impressions"
          change={ctrDelta}
          baseline={baseline}
          spark={data.current.map((d) => d.ctr)}
        />
        <Tile
          id="position"
          label="Average position"
          value={formatPosition(cur.position)}
          hint="Average position in Google results, weighted by impressions. Lower is better; 1 is the top."
          change={positionChange(cur.position, prev.position)}
          baseline={baseline}
          spark={[]}
        />
      </ul>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="gsc-clicks-title" data-testid="gsc-chart-clicks">
          <h3 id="gsc-clicks-title" className="panel-title mb-4">
            Clicks per day
          </h3>
          <TrendChart
            dates={dates}
            dateLabels={labels}
            series={[
              { label: "Clicks", values: data.current.map((d) => d.clicks), kind: "line" },
              { label: `Clicks, ${baseline}`, values: data.previous.map((d) => d.clicks), kind: "dashed" },
            ]}
            formatValue={count}
            formatAxis={axis}
            label={`Clicks per day, ${data.range.label}, with the previous ${data.range.days} days dashed`}
          />
        </section>
        <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="gsc-impr-title" data-testid="gsc-chart-impressions">
          <h3 id="gsc-impr-title" className="panel-title mb-4">
            Impressions per day
          </h3>
          <TrendChart
            dates={dates}
            dateLabels={labels}
            series={[
              { label: "Impressions", values: data.current.map((d) => d.impressions), kind: "line" },
              { label: `Impressions, ${baseline}`, values: data.previous.map((d) => d.impressions), kind: "dashed" },
            ]}
            formatValue={count}
            formatAxis={axis}
            label={`Impressions per day, ${data.range.label}, with the previous ${data.range.days} days dashed`}
          />
        </section>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <TopTable id="gsc-queries" title="Top queries" rows={data.queries} kind="query" />
        <TopTable id="gsc-pages" title="Top pages" rows={data.pages} kind="page" />
      </div>
      <p className="text-[0.75rem] text-muted">
        Google leaves out rare and private queries, so the top queries add up to less than the totals. Numbers are final data,
        so the range ends three days ago.
      </p>
    </div>
  );
}

/**
 * The whole "Google search results" section, with the keyword opportunities under it. `issues` and `origin` come
 * from the latest audit and SEO_SITE_URL (for the title and description rule and the Fix mapping); `access` is the
 * Shopify app's write access, as on the Site audit tab.
 */
export async function SearchConsoleSection({
  rangeKey,
  today,
  issues,
  origin,
  access,
  aiConfigured,
}: {
  rangeKey: GscRangeKey;
  today: string;
  issues: Issue[];
  origin: string | null;
  access: FixAccess;
  aiConfigured: boolean;
}) {
  const result = await loadSearchConsole(rangeKey, today);
  const opps = opportunitiesFrom(result, issues, origin);
  const state = result.status === "ok" ? (result.data.hasData ? "connected" : "empty") : result.status === "not_connected" ? "not_connected" : "error";

  return (
    <section aria-labelledby="google-title" data-testid="google-card" data-state={state}>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3 px-0.5">
        <h2 id="google-title" className="flex items-center gap-2.5 text-[0.8125rem] font-semibold tracking-[0.12em] text-fg-2 uppercase">
          Google search results
          {result.status === "not_connected" ? (
            <span className="pill tracking-normal text-muted normal-case">Not connected</span>
          ) : result.status === "error" ? (
            <span className="pill border-warn-line bg-warn-wash tracking-normal text-warn normal-case">Needs attention</span>
          ) : (
            <span className="pill border-good-line bg-good-wash tracking-normal text-good normal-case">Connected</span>
          )}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {result.status === "ok" ? <RangeLinks current={rangeKey} /> : null}
          {result.status !== "not_connected" ? <RefreshButton /> : null}
        </div>
      </div>

      {result.status === "ok" ? (
        <>
          <p className="mb-4 flex flex-wrap gap-x-2 gap-y-1 px-0.5 text-[0.8125rem] text-fg-2" data-testid="gsc-status">
            <span>
              <code className="font-mono text-fg">{result.data.siteUrl}</code>
              {result.data.permissionLevel && PERMISSION_LABEL[result.data.permissionLevel] ? (
                <span className="text-muted"> ({PERMISSION_LABEL[result.data.permissionLevel].toLowerCase()})</span>
              ) : null}
            </span>
            <span aria-hidden className="text-faint">·</span>
            <span>
              {customLabel(result.data.range.start, result.data.range.end, today)} vs the {result.data.range.days} days before
            </span>
            <span aria-hidden className="text-faint">·</span>
            <span title="Numbers are cached for an hour">Last refreshed {formatTimestamp(result.fetchedAt)}</span>
          </p>
          {result.data.hasData ? (
            <Results data={result.data} />
          ) : (
            <div className="card p-5 sm:p-6" data-testid="gsc-empty">
              <p className="text-[0.9375rem] leading-relaxed text-fg">{EMPTY_MESSAGE}</p>
            </div>
          )}
        </>
      ) : (
        <div className="card p-5 sm:p-6">
          <p className="mb-4 max-w-2xl text-[0.875rem] leading-relaxed text-fg-2">
            Real search queries, clicks, impressions and average position come from Google Search Console, read with a
            service account. The hub never scrapes Google.
          </p>
          <ProblemPanel problem={result.problem} context={result.context} />
        </div>
      )}
      <Opportunities state={opps.state} opportunities={opps.opportunities} rangeLabel={opps.rangeLabel} access={access} aiConfigured={aiConfigured} />
    </section>
  );
}
