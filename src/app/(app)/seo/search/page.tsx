import Link from "next/link";
import { TrackedQuestions } from "@/components/seo/questions";
import { SeoTabs } from "@/components/seo/seo-tabs";
import { CheckIcon } from "@/components/ui/icons";
import { Banner, PageHeader, SectionHeading } from "@/components/ui/page-header";
import { formatTimestamp, todayIso } from "@/lib/format";
import { listQuestions } from "@/lib/seo/press-data";
import { GSC_ENV, searchConsoleEnv } from "@/lib/seo/search-console";
import { latestAuditSummary } from "@/lib/seo/store";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Search and AI · SEO" };

function Ready({ ok, label, detail }: { ok: boolean | null; label: string; detail: string }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3 sm:px-5" data-ok={ok === null ? "na" : String(ok)}>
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

export default async function SeoSearchPage() {
  const supabase = await createClient();
  const [audit, questions] = await Promise.all([latestAuditSummary(supabase), listQuestions(supabase)]);
  const gsc = searchConsoleEnv();
  const missing = (!audit.ok && audit.missing) || (!questions.ok && questions.missing);
  const latest = audit.ok ? audit.data : null;
  const prelaunch = Boolean(latest?.summary?.prelaunch);
  const has = (code: string) => Boolean(latest?.issues.some((i) => i.code === code));

  return (
    <div>
      <PageHeader eyebrow="SEO" title="Search and AI" description="How the store shows up in Google and in AI assistants like ChatGPT, Gemini, Claude and Perplexity." />
      <SeoTabs current="/seo/search" />
      {missing ? (
        <div className="mb-6" data-testid="seo-missing">
          <Banner tone="info" role="status">
            The SEO area isn&apos;t set up yet. Run migration 0006 in Supabase.
          </Banner>
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card p-5 sm:p-6" aria-labelledby="google-title" data-testid="google-card">
          <div className="flex items-center justify-between gap-3">
            <h2 id="google-title" className="text-[1.0625rem] font-semibold tracking-[-0.02em]">
              Google results
            </h2>
            <span className="pill text-muted">Not connected</span>
          </div>
          <p className="mt-2 text-[0.875rem] leading-relaxed text-fg-2">
            Real search queries, clicks, impressions and average position come from Google Search Console. The hub doesn&apos;t scrape
            Google, so this stays empty until Search Console is connected.
          </p>
          <p className="mt-3 text-[0.75rem] text-muted">A future connection would read these Vercel variables:</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {GSC_ENV.map((n) => (
              <li key={n}>
                <code className="rounded-[6px] border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[0.75rem] text-fg-2">{n}</code>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[0.75rem] text-muted">
            {gsc.configured
              ? "The variables are set, but the connector isn't built yet."
              : "Meanwhile, open search.google.com/search-console to see the same numbers, and submit the sitemap there."}
          </p>
        </section>

        <section className="card p-5 sm:p-6" aria-labelledby="ai-title" data-testid="ai-card">
          <h2 id="ai-title" className="text-[1.0625rem] font-semibold tracking-[-0.02em]">
            AI search readiness
          </h2>
          <p className="mt-2 text-[0.875rem] leading-relaxed text-fg-2">
            AI assistants can only recommend pages they are allowed to read and can understand. From the latest audit
            {latest ? ` (${formatTimestamp(latest.finished_at ?? latest.started_at)}${prelaunch ? ", pre-launch: audited behind the storefront password" : ""})` : ""}:
          </p>
          {latest ? (
            <ul className="well mt-4 divide-y divide-line" data-testid="ai-readiness">
              {latest.site.robots.aiCrawlers.map((c) => {
                const untilLaunch = c.blocked && prelaunch && latest.site.robots.blocksAll;
                return (
                  <Ready
                    key={c.agent}
                    ok={untilLaunch ? null : !c.blocked}
                    label={`${c.agent} (${c.owner})`}
                    detail={
                      untilLaunch
                        ? `Blocked while the store is password protected (expected until launch). Used for ${c.purpose}.`
                        : c.blocked
                          ? `Blocked in robots.txt. Used for ${c.purpose}.`
                          : `Allowed. Used for ${c.purpose}.`
                    }
                  />
                );
              })}
              <Ready ok={!has("ai_nosnippet")} label="Pages can be quoted" detail={has("ai_nosnippet") ? "Some pages forbid snippets (nosnippet)." : "No page forbids snippets."} />
              <Ready
                ok={!has("product_schema_missing") && !has("jsonld_invalid")}
                label="Structured data"
                detail={has("product_schema_missing") || has("jsonld_invalid") ? "Some product data is missing or unreadable. See the audit." : "Product data is present and readable."}
              />
              <Ready ok={latest.site.llmsTxt ? true : null} label="llms.txt (optional)" detail={latest.site.llmsTxt ? "Found." : "Not found. Optional and not yet a standard; doesn't affect the score."} />
            </ul>
          ) : (
            <p className="mt-4 text-[0.8125rem] text-muted">
              No audit yet. <Link href="/seo" className="btn-link">Run the site audit</Link> to see these checks.
            </p>
          )}
        </section>
      </div>

      <section className="mt-10" aria-labelledby="questions-title">
        <SectionHeading id="questions-title" title="Tracked questions" aside="Checked by hand" />
        <div className="card p-5 sm:p-6">
          <p className="mb-4 max-w-2xl text-[0.875rem] leading-relaxed text-fg-2">
            Save questions customers might ask an AI assistant. Every few weeks, ask each one in ChatGPT, Gemini, Perplexity or Claude
            and log whether Harry Taylor Golf came up. The hub never asks the AI engines itself.
          </p>
          {questions.ok ? (
            <TrackedQuestions questions={questions.data.questions} results={questions.data.results} today={todayIso()} />
          ) : !questions.missing ? (
            <Banner tone="error" role="alert">
              Couldn&apos;t load the questions: {questions.message}
            </Banner>
          ) : (
            <p className="text-[0.8125rem] text-muted">Available once migration 0006 is run.</p>
          )}
        </div>
      </section>
    </div>
  );
}
