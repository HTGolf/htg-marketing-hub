import Link from "next/link";
import { ArrowRightIcon, CheckIcon, ExternalIcon } from "@/components/ui/icons";
import { SectionHeading } from "@/components/ui/page-header";
import { formatShortDate } from "@/lib/format";
import type { AuditComparison, Better, IssueGap } from "@/lib/seo/compare";
import type { CompetitorListEntry } from "@/lib/seo/competitor-store";
import type { FullAudit } from "@/lib/seo/store";
import { CATEGORY_LABELS, CATEGORY_ORDER, type AuditSummary, type Category } from "@/lib/seo/types";
import { scoreTone, SeverityChip } from "./audit-results";

const toneText = { good: "text-good", warn: "text-warn", bad: "text-bad", neutral: "text-fg" } as const;

export const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
};

function Delta({ ours, theirs, testId }: { ours: number | null; theirs: number | null; testId?: string }) {
  if (ours === null || theirs === null) return null;
  const d = theirs - ours;
  if (d === 0) return <span className="text-[0.75rem] text-muted" data-testid={testId}>even</span>;
  // Shown from our point of view: "+6 vs us" means they score higher.
  return (
    <span className={`text-[0.75rem] font-medium tabular-nums ${d > 0 ? "text-bad" : "text-good"}`} data-testid={testId} title={d > 0 ? "Ahead of HTG" : "Behind HTG"}>
      {d > 0 ? `+${d}` : `−${Math.abs(d)}`} vs us
    </span>
  );
}

const catScore = (s: AuditSummary | null, c: Category) => s?.categories.find((x) => x.category === c)?.score ?? null;

function ScoreCell({ score }: { score: number | null }) {
  if (score === null) return <span className="text-muted">–</span>;
  return <span className={`font-semibold tabular-nums ${toneText[scoreTone(score)]}`}>{score}</span>;
}

/** Every graded site in one table: our store first, then each competitor, with category scores. */
export function Scoreboard({ ours, entries }: { ours: FullAudit | null; entries: CompetitorListEntry[] }) {
  return (
    <div className="card overflow-x-auto" data-testid="scoreboard">
      <table className="w-full min-w-[46rem] text-left text-[0.875rem]">
        <caption className="sr-only">SEO scores of our store and each competitor, overall and by category</caption>
        <thead>
          <tr className="border-b border-line text-[0.75rem] text-muted">
            <th scope="col" className="px-4 py-3 font-medium sm:px-5">Site</th>
            <th scope="col" className="px-3 py-3 font-medium">Score</th>
            {CATEGORY_ORDER.map((c) => (
              <th key={c} scope="col" className="px-3 py-3 font-medium">
                {CATEGORY_LABELS[c].replace("On-page content", "Content").replace("AI search readiness", "AI search").replace("Structured data", "Structured")}
              </th>
            ))}
            <th scope="col" className="px-3 py-3 font-medium">Graded</th>
            <th scope="col" className="w-8 px-3 py-3">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          <tr className="bg-brand-wash/40" data-testid="scoreboard-ours">
            <th scope="row" className="px-4 py-3.5 font-medium sm:px-5">
              <span className="flex items-center gap-2">
                <span className="chip" data-tone="brand">Us</span>
                <span className="truncate">{ours ? hostOf(ours.site_url) : "Our store"}</span>
              </span>
            </th>
            <td className="px-3 py-3.5">
              <ScoreCell score={ours?.score ?? null} />
            </td>
            {CATEGORY_ORDER.map((c) => (
              <td key={c} className="px-3 py-3.5">
                <ScoreCell score={catScore(ours?.summary ?? null, c)} />
              </td>
            ))}
            <td className="px-3 py-3.5 text-[0.8125rem] text-muted">{ours ? formatShortDate(ours.finished_at ?? ours.started_at) : "Not yet"}</td>
            <td className="px-3 py-3.5">
              <Link href="/seo" className="text-muted hover:text-fg" aria-label="Open our site audit">
                <ArrowRightIcon size={15} />
              </Link>
            </td>
          </tr>
          {entries.map((e) => (
            <tr key={e.competitor.id} className="hover:bg-panel" data-testid="scoreboard-row" data-name={e.competitor.name}>
              <th scope="row" className="px-4 py-3.5 font-medium sm:px-5">
                <Link href={`/seo/competitors/${e.competitor.id}`} className="block hover:underline">
                  {e.competitor.name}
                </Link>
                <span className="block text-[0.75rem] font-normal text-muted">{hostOf(e.competitor.site_url)}</span>
              </th>
              <td className="px-3 py-3.5">
                {e.latest ? (
                  <span className="flex flex-col">
                    <ScoreCell score={e.latest.score} />
                    <Delta ours={ours?.score ?? null} theirs={e.latest.score} testId="score-delta" />
                  </span>
                ) : (
                  <span className="text-[0.8125rem] text-muted">{e.running ? "Grading…" : "Not graded"}</span>
                )}
              </td>
              {CATEGORY_ORDER.map((c) => (
                <td key={c} className="px-3 py-3.5">
                  <ScoreCell score={catScore(e.latest?.summary ?? null, c)} />
                </td>
              ))}
              <td className="px-3 py-3.5 text-[0.8125rem] text-muted">{e.latest ? formatShortDate(e.latest.finished_at ?? e.latest.started_at) : "–"}</td>
              <td className="px-3 py-3.5">
                <Link href={`/seo/competitors/${e.competitor.id}`} className="text-muted hover:text-fg" aria-label={`Open ${e.competitor.name}`}>
                  <ArrowRightIcon size={15} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Legend swatches: HTG is the brand color, the competitor a neutral ink. Names always shown next to the color. */
function Legend({ name }: { name: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-fg-2">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="h-2 w-3 rounded-sm bg-brand" />
        HTG
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="h-2 w-3 rounded-sm bg-fg-2" />
        {name}
      </span>
    </p>
  );
}

function Bar({ value, className, label }: { value: number; className: string; label: string }) {
  return (
    <div className="flex items-center gap-2" title={label}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-chart-track" aria-hidden>
        <div className={`h-full rounded-full ${className}`} style={{ width: `${Math.max(2, value)}%` }} />
      </div>
    </div>
  );
}

/** Both overall scores and every category, paired. */
export function HeadToHead({ name, comparison }: { name: string; comparison: AuditComparison }) {
  const { ours, theirs } = comparison;
  const lead = theirs.score - ours.score;
  return (
    <section className="card grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:gap-10" data-testid="head-to-head" aria-label="Head to head">
      <div>
        <p className="eyebrow">SEO score</p>
        <div className="mt-2 grid grid-cols-2 gap-4">
          <div>
            <p className="text-[0.75rem] text-muted">HTG</p>
            <p className="flex items-baseline gap-1">
              <span className={`num text-[3rem] leading-none ${toneText[scoreTone(ours.score)]}`} data-testid="ours-score">
                {ours.score}
              </span>
              <span className="text-muted">/100</span>
            </p>
          </div>
          <div>
            <p className="truncate text-[0.75rem] text-muted">{name}</p>
            <p className="flex items-baseline gap-1">
              <span className={`num text-[3rem] leading-none ${toneText[scoreTone(theirs.score)]}`} data-testid="theirs-score">
                {theirs.score}
              </span>
              <span className="text-muted">/100</span>
            </p>
          </div>
        </div>
        <p className="mt-4 text-[0.875rem] leading-relaxed text-fg-2" data-testid="lead-text">
          {lead > 0
            ? `${name} scores ${lead} point${lead === 1 ? "" : "s"} higher than our store.`
            : lead < 0
              ? `Our store scores ${-lead} point${lead === -1 ? "" : "s"} higher than ${name}.`
              : `Both sites score the same.`}{" "}
          Both were checked with the same audit ({ours.facts.pagesChecked} and {theirs.facts.pagesChecked} pages).
        </p>
      </div>
      <div>
        <div className="mb-3 flex justify-end">
          <Legend name={name} />
        </div>
        <ul className="space-y-4" aria-label="Score by category">
          {comparison.categories.map((c) => (
            <li key={c.category} data-testid={`compare-${c.category}`} data-better={c.better}>
              <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
                <span className="text-fg">{c.label}</span>
                <span className="text-[0.8125rem] tabular-nums text-fg-2">
                  HTG <span className="font-semibold text-fg">{c.ours}</span> · {name} <span className="font-semibold text-fg">{c.theirs}</span>
                </span>
              </div>
              <div className="mt-1.5 space-y-[3px]">
                <Bar value={c.ours} className="bg-brand" label={`HTG ${c.ours}`} />
                <Bar value={c.theirs} className="bg-fg-2" label={`${name} ${c.theirs}`} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function GapRow({ g, side }: { g: IssueGap; side: "theirs" | "ours" }) {
  return (
    <li className="px-4 py-3 sm:px-5" data-testid="gap" data-code={g.code}>
      <div className="flex flex-wrap items-center gap-2">
        <SeverityChip severity={g.severity} />
        <span className="text-[0.875rem] text-fg">{g.title}</span>
      </div>
      <p className="mt-1 text-[0.8125rem] text-muted">
        {side === "theirs"
          ? `A problem on ${g.count} of our pages or addresses (−${Math.round(g.points)} points). They don't have it.`
          : `A problem on ${g.count} of their pages or addresses. We don't have it.`}
      </p>
    </li>
  );
}

/** What the data shows each side doing better: checks passed, structured data used and measured facts. */
export function Strengths({ name, comparison }: { name: string; comparison: AuditComparison }) {
  const theirFacts = comparison.facts.filter((f) => f.better === "theirs");
  const ourFacts = comparison.facts.filter((f) => f.better === "ours");
  const theirsEmpty = !comparison.theyAvoid.length && !comparison.schemaOnlyTheirs.length && !theirFacts.length;
  const oursEmpty = !comparison.weAvoid.length && !comparison.schemaOnlyOurs.length && !ourFacts.length;
  return (
    <div className="mt-10 grid gap-8 lg:grid-cols-2">
      <section aria-labelledby="they-better">
        <SectionHeading id="they-better" title={`What ${name} does better`} />
        <div className="card divide-y divide-line" data-testid="they-better">
          {theirsEmpty ? <p className="px-5 py-5 text-[0.875rem] text-muted">Nothing the audit can measure. Our store is ahead or level everywhere.</p> : null}
          {comparison.theyAvoid.length ? <ul className="divide-y divide-line">{comparison.theyAvoid.slice(0, 8).map((g) => <GapRow key={g.code} g={g} side="theirs" />)}</ul> : null}
          {comparison.schemaOnlyTheirs.length ? (
            <p className="px-4 py-3 text-[0.8125rem] text-fg-2 sm:px-5" data-testid="schema-only-theirs">
              <span className="font-medium text-fg">Structured data only they use: </span>
              {comparison.schemaOnlyTheirs.join(", ")}
            </p>
          ) : null}
          {theirFacts.length ? <FactSummary labels={theirFacts.map((f) => f.label)} /> : null}
        </div>
      </section>
      <section aria-labelledby="we-better">
        <SectionHeading id="we-better" title="Where HTG is ahead" />
        <div className="card divide-y divide-line" data-testid="we-better">
          {oursEmpty ? <p className="px-5 py-5 text-[0.875rem] text-muted">Nothing the audit can measure yet.</p> : null}
          {comparison.weAvoid.length ? <ul className="divide-y divide-line">{comparison.weAvoid.slice(0, 8).map((g) => <GapRow key={g.code} g={g} side="ours" />)}</ul> : null}
          {comparison.schemaOnlyOurs.length ? (
            <p className="px-4 py-3 text-[0.8125rem] text-fg-2 sm:px-5">
              <span className="font-medium text-fg">Structured data only we use: </span>
              {comparison.schemaOnlyOurs.join(", ")}
            </p>
          ) : null}
          {ourFacts.length ? <FactSummary labels={ourFacts.map((f) => f.label)} /> : null}
        </div>
      </section>
    </div>
  );
}

/** The measured facts one side wins, as one line (the numbers are in the Side by side table). */
function FactSummary({ labels }: { labels: string[] }) {
  return (
    <p className="px-4 py-3 text-[0.8125rem] text-fg-2 sm:px-5" data-testid="fact-summary">
      <span className="font-medium text-fg">Ahead on: </span>
      {labels.map((l) => l.charAt(0).toLowerCase() + l.slice(1)).join(", ")}.{" "}
      <a href="#facts-title" className="underline underline-offset-2 hover:text-fg">
        See the numbers
      </a>
    </p>
  );
}

const BETTER_LABEL: Record<Better, string> = { ours: "HTG", theirs: "Them", same: "Even" };

/** Every measured fact, side by side. */
export function FactsTable({ name, comparison }: { name: string; comparison: AuditComparison }) {
  return (
    <section aria-labelledby="facts-title" className="mt-10">
      <SectionHeading id="facts-title" title="Side by side" />
      <div className="card overflow-x-auto" data-testid="facts-table">
        <table className="w-full min-w-[34rem] text-left text-[0.875rem]">
          <thead>
            <tr className="border-b border-line text-[0.75rem] text-muted">
              <th scope="col" className="px-4 py-3 font-medium sm:px-5">Measure</th>
              <th scope="col" className="px-3 py-3 font-medium">HTG</th>
              <th scope="col" className="px-3 py-3 font-medium">{name}</th>
              <th scope="col" className="px-3 py-3 font-medium">Ahead</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {comparison.facts.map((f) => (
              <tr key={f.key} data-testid={`fact-${f.key}`} data-better={f.better}>
                <th scope="row" className="px-4 py-3 font-normal text-fg sm:px-5">{f.label}</th>
                <td className="px-3 py-3 tabular-nums text-fg-2">{f.ours}</td>
                <td className="px-3 py-3 tabular-nums text-fg-2">{f.theirs}</td>
                <td className="px-3 py-3">
                  <span className="chip" data-tone={f.better === "ours" ? "good" : f.better === "theirs" ? "warn" : "neutral"}>
                    {f.better === "ours" ? <CheckIcon size={11} strokeWidth={2.6} /> : null}
                    {BETTER_LABEL[f.better]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The competitor's own findings, compact (no fix steps: those are written for our store). */
export function TheirIssues({ audit, name }: { audit: FullAudit; name: string }) {
  const issues = audit.issues.filter((i) => !i.expected);
  return (
    <section aria-labelledby="their-issues" className="mt-10">
      <SectionHeading id="their-issues" title={`${name}'s issues`} aside={`${issues.length} found`} />
      {issues.length ? (
        <ul className="card divide-y divide-line" data-testid="their-issues">
          {issues.map((i) => (
            <li key={i.code} className="flex items-center gap-3 px-4 py-3 sm:px-5" data-code={i.code}>
              <SeverityChip severity={i.severity} />
              <span className="min-w-0 flex-1 text-[0.875rem] text-fg">{i.title}</span>
              <span className="hidden text-[0.75rem] text-muted sm:inline">{CATEGORY_LABELS[i.category]}</span>
              <span className="pill tabular-nums">{i.count}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="card px-5 py-6 text-[0.875rem] text-muted">The audit found no issues on their site.</p>
      )}
    </section>
  );
}

export function SiteLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-fg-2 underline-offset-2 hover:text-fg hover:underline">
      {hostOf(url)}
      <ExternalIcon size={13} />
    </a>
  );
}
