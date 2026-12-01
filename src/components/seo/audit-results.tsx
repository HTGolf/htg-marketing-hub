import { CheckIcon, DownloadIcon } from "@/components/ui/icons";
import { SectionHeading } from "@/components/ui/page-header";
import { formatShortDate, formatTimestamp } from "@/lib/format";
import type { AuditDiff, DiffEntry } from "@/lib/seo/diff";
import { ruleFor } from "@/lib/seo/rules";
import type { AuditListRow, FullAudit } from "@/lib/seo/store";
import { CATEGORY_LABELS, CATEGORY_ORDER, type Category, type Issue, type Severity } from "@/lib/seo/types";

const SEVERITY_TONE: Record<Severity, string> = { critical: "bad", warning: "warn", info: "neutral" };
const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", warning: "Warning", info: "Info" };

export function scoreTone(score: number | null): "good" | "warn" | "bad" | "neutral" {
  if (score === null) return "neutral";
  return score >= 80 ? "good" : score >= 50 ? "warn" : "bad";
}
const toneText = { good: "text-good", warn: "text-warn", bad: "text-bad", neutral: "text-fg" } as const;
const toneBar = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", neutral: "bg-fg-2" } as const;

export function SeverityChip({ severity }: { severity: Severity }) {
  return (
    <span className="chip" data-tone={SEVERITY_TONE[severity]}>
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

function shortUrl(url: string, origin: string) {
  return url.startsWith(origin) ? url.slice(origin.length) || "/" : url;
}

/** "Pre-launch: audited behind the storefront password", on a run and its results. */
export function PrelaunchLabel({ className = "" }: { className?: string }) {
  return (
    <p className={`flex flex-wrap items-center gap-2 text-[0.8125rem] text-fg-2 ${className}`} data-testid="prelaunch-label">
      <span className="chip" data-tone="brand">
        Pre-launch
      </span>
      <span>Audited behind the storefront password</span>
    </p>
  );
}

export function ScoreCard({ audit }: { audit: FullAudit }) {
  const summary = audit.summary!;
  const tone = scoreTone(audit.score);
  return (
    <section className="card grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:gap-10" data-testid="audit-score">
      <div>
        <p className="eyebrow">SEO score</p>
        <p className="mt-2 flex items-baseline gap-1.5">
          <span className={`num text-[4rem] leading-none ${toneText[tone]}`} data-testid="score-value">
            {audit.score}
          </span>
          <span className="text-lg text-muted">/ 100</span>
        </p>
        <p className="mt-3 text-[0.8125rem] text-muted">
          {summary.pagesChecked} pages checked · {formatTimestamp(audit.finished_at ?? audit.started_at)}
        </p>
        {summary.prelaunch ? <PrelaunchLabel className="mt-3" /> : null}
        <div className="mt-4 flex flex-wrap gap-1.5">
          <span className="chip" data-tone="bad">
            {summary.counts.critical} critical
          </span>
          <span className="chip" data-tone="warn">
            {summary.counts.warning} warnings
          </span>
          <span className="chip" data-tone="neutral">
            {summary.counts.info} info
          </span>
          {summary.expected ? (
            <span className="chip" data-tone="neutral" data-testid="expected-count">
              {summary.expected} expected until launch
            </span>
          ) : null}
        </div>
      </div>
      <div>
        <ul className="space-y-3.5" aria-label="Score by category">
          {summary.categories.map((c) => {
            const t = scoreTone(c.score);
            return (
              <li key={c.category} data-testid={`category-${c.category}`}>
                <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
                  <span className="text-fg">
                    {CATEGORY_LABELS[c.category]} <span className="text-[0.75rem] text-muted">· {c.weight}% of score</span>
                  </span>
                  <span className={`font-semibold tabular-nums ${toneText[t]}`}>{c.score}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-chart-track" aria-hidden>
                  <div className={`h-full rounded-full ${toneBar[t]}`} style={{ width: `${Math.max(2, c.score)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        <details className="mt-5 text-[0.8125rem] text-muted">
          <summary className="cursor-pointer font-medium text-fg-2 hover:text-fg">How the score works</summary>
          <p className="mt-2 leading-relaxed">
            Each category starts at 100. Every issue takes points off its category: up to 25 for critical, 10 for a warning and 3
            for info. Page issues take 40% of those points when one page is affected, rising to all of them when every page is.
            Site-wide issues always take the full amount. The overall score is the weighted average of the five categories.
            Optional checks like llms.txt take nothing off.
            {summary.prelaunch
              ? " This run was audited behind the storefront password: findings the password causes (robots.txt blocking everything, no sitemap, noindex on every page) are shown as expected until launch and take nothing off."
              : ""}
          </p>
        </details>
      </div>
    </section>
  );
}

function Check({ ok, label, detail, testId }: { ok: boolean | null; label: string; detail: string; testId?: string }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3 sm:px-5" data-testid={testId} data-ok={ok === null ? "na" : String(ok)}>
      <span
        aria-hidden
        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
          ok === null ? "border-line-strong text-muted" : ok ? "border-good-line bg-good-wash text-good" : "border-warn-line bg-warn-wash text-warn"
        }`}
      >
        {ok ? <CheckIcon size={11} strokeWidth={2.6} /> : <span className="text-[0.6875rem] font-bold">{ok === null ? "–" : "!"}</span>}
      </span>
      <div className="min-w-0">
        <p className="text-[0.875rem] text-fg">{label}</p>
        <p className="text-[0.8125rem] text-muted">{detail}</p>
      </div>
    </li>
  );
}

export function SiteChecks({ audit }: { audit: FullAudit }) {
  const s = audit.site;
  const pre = Boolean(audit.summary?.prelaunch);
  const robotsBad = !s.robots.present || s.robots.blocksAll;
  const until = " (expected until launch: the store is password protected)";
  return (
    <ul className="well divide-y divide-line" data-testid="site-checks">
      <Check
        ok={pre && robotsBad ? null : s.robots.present && !s.robots.blocksAll}
        label="robots.txt"
        detail={
          (!s.robots.present ? "Not found" : s.robots.blocksAll ? "Blocks search engines from the whole site" : "Found and lets search engines in") +
          (pre && robotsBad ? until : "")
        }
      />
      <Check
        ok={pre && !s.sitemap.present ? null : s.sitemap.present}
        label="Sitemap"
        detail={
          s.sitemap.present
            ? `${s.sitemap.urls} addresses${s.sitemap.isIndex ? ` across ${s.sitemap.children} sitemap${s.sitemap.children === 1 ? "" : "s"}` : ""}`
            : `Not found${pre ? until : ""}`
        }
      />
      <Check
        ok={s.httpsRedirect === "skipped" ? null : s.httpsRedirect === "ok"}
        label="http to https redirect"
        detail={{ ok: "http:// sends visitors to https://", missing: "http:// does not redirect", error: "Couldn't check", skipped: "Not checked for this address" }[s.httpsRedirect]}
      />
      <Check
        ok={s.www.status === "skipped" || s.www.status === "unreachable" ? null : s.www.status === "ok"}
        label="www and non-www"
        detail={
          { ok: `${s.www.alternate} redirects to the main address`, inconsistent: `${s.www.alternate} shows the site instead of redirecting`, unreachable: `${s.www.alternate} doesn't answer (fine if unused)`, skipped: "Not checked for this address" }[s.www.status]
        }
      />
    </ul>
  );
}

export function DiffPanel({ diff, previousDate }: { diff: AuditDiff; previousDate: string }) {
  const block = (title: string, list: DiffEntry[], tone: string, testId: string, open = false) => (
    <details className="card p-4 sm:p-5" open={open} data-testid={testId}>
      <summary className="flex cursor-pointer items-center justify-between gap-3">
        <span className="font-medium text-fg">{title}</span>
        <span className="chip" data-tone={tone}>
          {list.reduce((s, e) => s + e.urls.length, 0)}
        </span>
      </summary>
      {list.length ? (
        <ul className="mt-3 space-y-2.5 text-[0.8125rem]">
          {list.map((e) => (
            <li key={e.code}>
              <p className="text-fg-2">
                {e.title} <span className="text-muted">({e.urls.length})</span>
              </p>
              <ul className="mt-1 space-y-0.5 text-muted">
                {e.urls.slice(0, 6).map((u) => (
                  <li key={u} className="truncate">
                    {u}
                  </li>
                ))}
                {e.urls.length > 6 ? <li>and {e.urls.length - 6} more</li> : null}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[0.8125rem] text-muted">Nothing here.</p>
      )}
    </details>
  );
  return (
    <section aria-labelledby="diff-title" className="mt-10">
      <SectionHeading id="diff-title" title="Since the last audit" aside={`Compared with ${formatShortDate(previousDate.slice(0, 10))}`} />
      <div className="grid gap-3 md:grid-cols-3" data-testid="audit-diff">
        {block("Fixed", diff.fixed, "good", "diff-fixed", true)}
        {block("New", diff.added, "bad", "diff-new", true)}
        {block("Still open", diff.open, "neutral", "diff-open")}
      </div>
    </section>
  );
}

/** Score trend: one series, so no legend; each point has a hover title and the table below is the table view. */
function Trend({ runs }: { runs: AuditListRow[] }) {
  const pts = runs.filter((r) => r.status === "done" && r.score !== null).reverse();
  if (pts.length < 2) return null;
  const W = 600;
  const H = 120;
  const pad = 12;
  const x = (i: number) => pad + (i * (W - pad * 2)) / (pts.length - 1);
  const y = (s: number) => pad + ((100 - s) * (H - pad * 2)) / 100;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.score!).toFixed(1)}`).join(" ");
  return (
    <figure className="card p-4 sm:p-5" data-testid="score-trend">
      <figcaption className="panel-title mb-2">Score over the last {pts.length} audits</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full" role="img" aria-label={`Scores: ${pts.map((p) => p.score).join(", ")}`} preserveAspectRatio="none">
        {[0, 50, 100].map((g) => (
          <line key={g} x1={pad} x2={W - pad} y1={y(g)} y2={y(g)} className="stroke-chart-grid" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        <path d={d} fill="none" className="stroke-chart-sales" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {pts.map((p, i) => (
          <g key={p.id}>
            <circle cx={x(i)} cy={y(p.score!)} r={10} className="fill-transparent" />
            <circle cx={x(i)} cy={y(p.score!)} r={4} className="fill-chart-sales stroke-canvas" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            <title>{`${formatShortDate(p.started_at.slice(0, 10))}: ${p.score}`}</title>
          </g>
        ))}
      </svg>
    </figure>
  );
}

export function History({ runs }: { runs: AuditListRow[] }) {
  return (
    <section aria-labelledby="history-title" className="mt-10">
      <SectionHeading id="history-title" title="History" aside={runs.length === 1 ? "1 run kept" : `Last ${runs.length} runs kept`} />
      <div className="space-y-3">
        <Trend runs={runs} />
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[30rem] text-left text-[0.8125rem]" data-testid="audit-history">
            <thead className="text-muted">
              <tr className="border-b border-line">
                <th className="px-4 py-2.5 font-medium sm:px-5">Date</th>
                <th className="px-4 py-2.5 font-medium">Score</th>
                <th className="px-4 py-2.5 font-medium">Pages</th>
                <th className="px-4 py-2.5 font-medium">Issues</th>
                <th className="px-4 py-2.5 font-medium sm:px-5">Export</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2.5 text-fg-2 sm:px-5">
                    {formatTimestamp(r.started_at)}
                    {r.summary?.prelaunch ? (
                      <span className="chip ml-2" data-tone="brand" data-testid="history-prelaunch" title="Audited behind the storefront password">
                        Pre-launch
                      </span>
                    ) : null}
                  </td>
                  <td className={`px-4 py-2.5 font-semibold tabular-nums ${toneText[scoreTone(r.score)]}`}>
                    {r.status === "done" ? r.score : r.status === "running" ? <span className="font-normal text-muted">Running</span> : <span className="font-normal text-muted">Stopped</span>}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-fg-2">{r.pages_done}</td>
                  <td className="px-4 py-2.5 text-fg-2">
                    {r.summary ? `${r.summary.counts.critical} critical, ${r.summary.counts.warning} warnings` : "–"}
                  </td>
                  <td className="px-4 py-2.5 sm:px-5">
                    {r.status === "done" ? (
                      <a className="btn-link" href={`/api/seo/audits/${r.id}/csv`} download>
                        CSV
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function IssueRow({ issue, origin }: { issue: Issue; origin: string }) {
  const rule = ruleFor(issue.code);
  return (
    <li>
      <details className="group card" data-testid="issue" data-code={issue.code} data-severity={issue.severity}>
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 sm:px-5 [&::-webkit-details-marker]:hidden">
          <SeverityChip severity={issue.severity} />
          <span className="min-w-0 flex-1 text-[0.9375rem] text-fg">{issue.title}</span>
          {issue.expected ? (
            <span className="chip" data-tone="neutral" data-testid="expected-chip">
              Expected until launch
            </span>
          ) : null}
          <span className="hidden text-[0.75rem] text-muted sm:inline">{CATEGORY_LABELS[issue.category]}</span>
          <span className="pill tabular-nums" title="Pages or addresses affected">
            {issue.count}
          </span>
        </summary>
        <div className="grid gap-5 border-t border-line px-4 py-4 sm:px-5 md:grid-cols-2">
          <div className="space-y-3 text-[0.875rem] leading-relaxed">
            <div>
              <p className="eyebrow mb-1">Why it matters</p>
              <p className="text-fg-2">{rule?.why}</p>
            </div>
            <div>
              <p className="eyebrow mb-1">How to fix</p>
              <p className="text-fg-2">{rule?.fix}</p>
            </div>
            <p className="text-[0.75rem] text-muted">
              {issue.expected
                ? "Expected until launch: the storefront password causes this, so it doesn't count against the score. Check it again after launch."
                : issue.points
                  ? `Takes ${issue.points} points off ${CATEGORY_LABELS[issue.category]}.`
                  : "Informational: doesn't change the score."}
            </p>
          </div>
          <div className="min-w-0">
            <p className="eyebrow mb-1">Affected ({issue.count})</p>
            <ul className="max-h-72 space-y-1.5 overflow-y-auto text-[0.8125rem]">
              {issue.items.map((it, i) => (
                <li key={`${it.url}-${i}`} className="min-w-0">
                  <a href={it.url} target="_blank" rel="noopener noreferrer" className="block truncate text-fg-2 hover:text-fg">
                    {shortUrl(it.url, origin)}
                  </a>
                  {it.note ? <p className="truncate text-muted">{it.note}</p> : null}
                </li>
              ))}
              {issue.count > issue.items.length ? <li className="text-muted">and {issue.count - issue.items.length} more (in the CSV)</li> : null}
            </ul>
          </div>
        </div>
      </details>
    </li>
  );
}

export function IssueList({ audit, category }: { audit: FullAudit; category: Category | null }) {
  const issues = category ? audit.issues.filter((i) => i.category === category) : audit.issues;
  const scored = issues.filter((i) => !i.expected);
  const expected = issues.filter((i) => i.expected);
  return (
    <section aria-labelledby="issues-title" className="mt-10">
      <SectionHeading
        id="issues-title"
        title="Issues"
        aside={
          <a className="btn-ghost btn-sm" href={`/api/seo/audits/${audit.id}/csv`} download data-testid="export-csv">
            <DownloadIcon size={15} />
            Export CSV
          </a>
        }
      />
      <nav aria-label="Filter issues" className="mb-3.5 flex flex-wrap gap-2">
        <a className="filter-chip" href="/seo#issues-title" aria-current={category === null ? "true" : undefined}>
          All ({audit.issues.length})
        </a>
        {CATEGORY_ORDER.map((c) => {
          const n = audit.issues.filter((i) => i.category === c).length;
          return (
            <a key={c} className="filter-chip" href={`/seo?category=${c}#issues-title`} aria-current={category === c ? "true" : undefined}>
              {CATEGORY_LABELS[c]} ({n})
            </a>
          );
        })}
      </nav>
      {scored.length ? (
        <ul className="space-y-2" data-testid="issue-list">
          {scored.map((i) => (
            <IssueRow key={i.code} issue={i} origin={audit.site.origin} />
          ))}
        </ul>
      ) : (
        <p className="card px-5 py-6 text-[0.875rem] text-muted">No issues here. Nice work.</p>
      )}
      {expected.length ? (
        <div className="mt-6" data-testid="expected-issues">
          <p className="panel-title">Expected until launch</p>
          <p className="mb-3 mt-1 max-w-2xl text-[0.8125rem] text-muted">
            The store is still behind its storefront password, which hides it from search engines on purpose. These go away when you
            launch and don&apos;t count against the score. Run the audit again after launch to confirm.
          </p>
          <ul className="space-y-2">
            {expected.map((i) => (
              <IssueRow key={i.code} issue={i} origin={audit.site.origin} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
