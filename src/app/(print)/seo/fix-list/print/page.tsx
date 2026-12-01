import Link from "next/link";
import { PrintButton } from "@/components/seo/print-button";
import { formatTimestamp } from "@/lib/format";
import { opportunityNumbers, opportunityTitle, TICK_LABELS } from "@/lib/seo/fix-list";
import { loadFixListData, loadLatestFullAudit } from "@/lib/seo/fix-list-data";
import { FIELD_LABELS } from "@/lib/seo/fix-targets";
import { loadOpportunities } from "@/lib/seo/opportunities-load";
import { CATEGORY_LABELS } from "@/lib/seo/types";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "SEO fix list" };

const SEVERITY: Record<string, string> = { critical: "Critical", warning: "Warning", info: "Info" };

/**
 * The fix list as a clean, light, printable page (its own print tokens in globals.css, `.fixsheet`). The browser's
 * print dialog saves it as a PDF. Reads the database only.
 */
export default async function FixListPrintPage() {
  const supabase = await createClient();
  const latest = await loadLatestFullAudit(supabase);
  if (!latest.ok || !latest.audit) {
    return (
      <main className="fixsheet">
        <div className="fixsheet-page">
          <h1>SEO fix list</h1>
          <p>{latest.ok ? "There's no finished audit yet. Run one on the SEO page first." : latest.message}</p>
          <p>
            <Link href="/seo">Back to SEO</Link>
          </p>
        </div>
      </main>
    );
  }
  const audit = latest.audit;
  const [data, opps] = await Promise.all([loadFixListData(supabase, audit), loadOpportunities(audit.issues)]);
  const open = data.rows.filter((r) => !r.expected);
  const expected = data.rows.filter((r) => r.expected);
  const tickBy = new Map(data.ticks.map((t) => [t.key, t]));
  const fixed = data.ticks.filter((t) => t.status === "fixed");

  return (
    <main className="fixsheet" data-testid="fix-print">
      <div className="fixsheet-page">
        <div className="fixsheet-actions">
          <PrintButton />
          <Link href="/seo">Back to SEO</Link>
        </div>
        <header className="fixsheet-head">
          <p className="fixsheet-eyebrow">Harry Taylor Golf · SEO</p>
          <h1>Fix list</h1>
          <p className="fixsheet-meta">
            {audit.site.origin} · audit of {formatTimestamp(audit.finished_at ?? audit.started_at)} · score {audit.score ?? "–"} / 100
            {audit.summary?.prelaunch ? " · pre-launch (behind the storefront password)" : ""}
          </p>
          <p className="fixsheet-meta">
            {open.length} item{open.length === 1 ? "" : "s"} to fix, most important first. Tick each one when it&apos;s done; the next audit
            confirms it.
          </p>
        </header>

        {open.length ? (
          <table className="fixsheet-table" data-testid="print-rows">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Done</th>
                <th scope="col">Problem and page</th>
                <th scope="col">How to fix</th>
              </tr>
            </thead>
            <tbody>
              {open.map((r) => {
                const t = tickBy.get(r.key);
                return (
                  <tr key={r.key} data-severity={r.severity}>
                    <td className="fixsheet-num">{r.priority}</td>
                    <td>
                      <span className="fixsheet-box" aria-label={t ? "Ticked" : "Not ticked"}>
                        {t ? "✓" : ""}
                      </span>
                    </td>
                    <td>
                      <p className="fixsheet-problem">
                        <span className={`fixsheet-sev fixsheet-sev-${r.severity}`}>{SEVERITY[r.severity]}</span> {r.problem}
                      </p>
                      <p className="fixsheet-url">{r.path}</p>
                      {r.note ? <p className="fixsheet-note">{r.note}</p> : null}
                      <p className="fixsheet-note">{CATEGORY_LABELS[r.category]}</p>
                      {t ? <p className="fixsheet-note">{TICK_LABELS[t.status]}</p> : null}
                    </td>
                    <td>
                      <p>{r.howToFix}</p>
                      {r.fix ? <p className="fixsheet-note">Can be fixed in the hub: open the SEO page and press Fix ({FIELD_LABELS[r.fix.field]}).</p> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p>Nothing to fix. Nice work.</p>
        )}

        {opps.opportunities.length ? (
          <section className="fixsheet-section" data-testid="print-opportunities">
            <h2>Keyword opportunities</h2>
            <p className="fixsheet-meta">
              From Google Search Console ({opps.rangeLabel}), by plain rules: queries close to the top, listings with few clicks for their
              position, and pages Google shows whose title or description needs work.
            </p>
            <table className="fixsheet-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Done</th>
                  <th scope="col">Opportunity</th>
                  <th scope="col">What would help</th>
                </tr>
              </thead>
              <tbody>
                {opps.opportunities.map((o, i) => (
                  <tr key={o.id}>
                    <td className="fixsheet-num">K{i + 1}</td>
                    <td>
                      <span className="fixsheet-box" aria-label="Not ticked" />
                    </td>
                    <td>
                      <p className="fixsheet-problem">{opportunityTitle(o)}</p>
                      {o.path ? <p className="fixsheet-url">{o.path}</p> : null}
                      <p className="fixsheet-note">{o.why}</p>
                      <p className="fixsheet-note">{opportunityNumbers(o, opps.rangeLabel)}</p>
                    </td>
                    <td>
                      <p>{o.help}</p>
                      {o.fixes.length ? (
                        <p className="fixsheet-note">
                          Can be fixed in the hub: SEO, Search and AI, Opportunities, Fix ({o.fixes.map((f) => FIELD_LABELS[f.field]).join(", ")}).
                        </p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}

        {expected.length ? (
          <section className="fixsheet-section" data-testid="print-expected">
            <h2>Expected until launch: no action needed</h2>
            <p className="fixsheet-meta">The storefront password causes these on purpose. They go away at launch.</p>
            <ul>
              {expected.map((r) => (
                <li key={r.key}>
                  {r.problem} <span className="fixsheet-url">{r.path}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {fixed.length ? (
          <section className="fixsheet-section" data-testid="print-fixed">
            <h2>Confirmed fixed</h2>
            <ul>
              {fixed.map((t) => (
                <li key={t.key}>
                  {t.tick.page_url} <span className="fixsheet-note">({t.tick.issue_code.replace(/_/g, " ")})</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <p className="fixsheet-foot">Made by the HTG Marketing Hub from the saved audit. No AI was used for this list.</p>
      </div>
    </main>
  );
}
