import Link from "next/link";
import { notFound } from "next/navigation";
import { AuditRunner } from "@/components/seo/audit-runner";
import { ScoreCard } from "@/components/seo/audit-results";
import { RemoveCompetitorButton, TakeawaysPanel } from "@/components/seo/competitor-client";
import { FactsTable, HeadToHead, SiteLink, Strengths, TheirIssues } from "@/components/seo/competitors";
import { SeoTabs } from "@/components/seo/seo-tabs";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { hashInput } from "@/lib/suggestions/hash";
import { compareAudits } from "@/lib/seo/compare";
import { loadCompetitorDetail, loadLatestOwnAudit } from "@/lib/seo/competitor-store";
import { takeawaysInput } from "@/lib/seo/competitor-takeaways";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Competitor · SEO" };

/** One competitor next to our store. Reads saved results only; grading and AI run on a button press. */
export default async function CompetitorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ grade?: string }> }) {
  const { id } = await params;
  const { grade } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [detail, ours] = await Promise.all([loadCompetitorDetail(supabase, id), loadLatestOwnAudit(supabase)]);
  if (detail.ok && !detail.data) notFound();

  const back = (
    <Link href="/seo/competitors" className="btn-link mb-4 inline-flex items-center gap-1.5 text-[0.8125rem]">
      <ArrowLeftIcon size={14} />
      All competitors
    </Link>
  );

  if (!detail.ok || !detail.data) {
    return (
      <div>
        {back}
        <PageHeader eyebrow="Competitor" title="Competitor" />
        <SeoTabs current="/seo/competitors" />
        <Banner tone={!detail.ok && detail.missing ? "info" : "error"} role="alert">
          {!detail.ok ? detail.message : "Not found."}
        </Banner>
      </div>
    );
  }

  const { entry, audit } = detail.data;
  const { competitor } = entry;
  const comparison = audit && ours ? compareAudits(ours, audit) : null;
  const stale =
    Boolean(audit?.takeaways && comparison && ours && audit) &&
    hashInput(takeawaysInput({ competitorName: competitor.name, ours: ours!, theirs: audit!, comparison: comparison! })) !== audit!.takeaways!.hash;

  return (
    <div>
      {back}
      <PageHeader
        eyebrow="Competitor"
        title={competitor.name}
        description={<SiteLink url={competitor.site_url} />}
        actions={
          <>
            <AuditRunner
              initial={entry.running}
              hasResults={Boolean(audit)}
              startUrl={`/api/seo/competitors/${competitor.id}/grade`}
              stepBase="/api/seo/competitor-audits"
              labels={{ run: "Grade site", again: "Grade again", busy: "Grading…", resume: "Continue grading" }}
              testId="grade-competitor"
              doneMessage={`${competitor.name} graded.`}
              autoStart={grade === "1" && !audit && !entry.running}
            />
            <RemoveCompetitorButton id={competitor.id} name={competitor.name} />
          </>
        }
      />
      <SeoTabs current="/seo/competitors" />
      {entry.failed && !entry.running ? (
        <div className="mb-6" data-testid="grade-failed">
          <Banner tone="warn" role="status">
            The last grading run stopped: {entry.failed}
          </Banner>
        </div>
      ) : null}
      {!audit ? (
        <div className="empty-state" data-testid="competitor-not-graded">
          <p className="empty-title">Not graded yet</p>
          <p className="empty-text">Press Grade site to check it with the same audit as our store. It takes a minute or two; keep the page open while it runs.</p>
        </div>
      ) : (
        <>
          {comparison ? <HeadToHead name={competitor.name} comparison={comparison} /> : <ScoreCard audit={audit} />}
          <TakeawaysPanel
            competitorId={competitor.id}
            name={competitor.name}
            initial={audit.takeaways}
            stale={stale}
            canCompare={Boolean(ours)}
            aiConfigured={isAiConfigured()}
            aiNotConnectedMessage={AI_NOT_CONNECTED_MESSAGE}
          />
          {comparison ? (
            <>
              <Strengths name={competitor.name} comparison={comparison} />
              <FactsTable name={competitor.name} comparison={comparison} />
            </>
          ) : null}
          <TheirIssues audit={audit} name={competitor.name} />
        </>
      )}
    </div>
  );
}
