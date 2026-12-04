import { AddCompetitorForm } from "@/components/seo/competitor-client";
import { Scoreboard } from "@/components/seo/competitors";
import { SeoTabs } from "@/components/seo/seo-tabs";
import { Banner, PageHeader, SectionHeading } from "@/components/ui/page-header";
import { readMaxPages } from "@/lib/seo/config";
import { listCompetitors, loadLatestOwnAudit } from "@/lib/seo/competitor-store";
import { MAX_COMPETITORS } from "@/lib/seo/competitors";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Competitors · SEO" };

/** Every competitor's grade next to ours. Reads saved results only; nothing is fetched from any site here. */
export default async function CompetitorsPage() {
  const supabase = await createClient();
  const [list, ours] = await Promise.all([listCompetitors(supabase), loadLatestOwnAudit(supabase)]);

  return (
    <div>
      <PageHeader
        eyebrow="SEO"
        title="Competitors"
        description="Grade other golf websites with the same audit as our store, see where they beat us, and get specific ideas we can use."
      />
      <SeoTabs current="/seo/competitors" />
      {!list.ok ? (
        <div data-testid={list.missing ? "competitors-missing" : undefined}>
          <Banner tone={list.missing ? "info" : "error"} role={list.missing ? "status" : "alert"}>
            {list.message}
          </Banner>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="board-title" className="min-w-0">
            <SectionHeading id="board-title" title="Scoreboard" aside={`${list.data.length} of ${MAX_COMPETITORS} sites`} />
            {!ours ? (
              <div className="mb-4">
                <Banner tone="info" role="status">
                  Our store hasn&apos;t been audited yet. Run the Site audit to compare with it.
                </Banner>
              </div>
            ) : null}
            {list.data.length ? (
              <Scoreboard ours={ours} entries={list.data} />
            ) : (
              <div className="empty-state" data-testid="competitors-empty">
                <p className="empty-title">No competitors yet</p>
                <p className="empty-text">Add a competitor&apos;s website on the right. It is graded with the same checks as our store.</p>
              </div>
            )}
          </section>
          <section aria-labelledby="add-title">
            <SectionHeading id="add-title" title="Add a site" />
            <AddCompetitorForm disabled={list.data.length >= MAX_COMPETITORS ? `You can compare up to ${MAX_COMPETITORS} sites. Remove one first.` : null} />
            <div className="mt-4 space-y-2 px-0.5 text-[0.8125rem] leading-relaxed text-muted">
              <p>
                Grading reads up to {readMaxPages()} public pages of the site, like a search engine would. It follows the site&apos;s robots.txt, runs only
                when you press Grade, and costs nothing.
              </p>
              <p>The AI takeaways are one short call, only when you ask for them.</p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
