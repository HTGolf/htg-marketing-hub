import { AuditRunner } from "@/components/seo/audit-runner";
import { DiffPanel, History, IssueList, ScoreCard, SiteChecks } from "@/components/seo/audit-results";
import { FixList } from "@/components/seo/fix-list";
import { SeoSetup, SeoTabs } from "@/components/seo/seo-tabs";
import { SuggestionsPanel } from "@/components/suggestions/suggestions-panel";
import { Banner, PageHeader, SectionHeading } from "@/components/ui/page-header";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { readSeoConfig } from "@/lib/seo/config";
import { diffAudits } from "@/lib/seo/diff";
import { loadFixListData } from "@/lib/seo/fix-list-data";
import { FIX_SETUP_MESSAGE } from "@/lib/seo/fix-store";
import { missingFixScopes, type FixAccess } from "@/lib/seo/fix-targets";
import { cachedScopes, liveAdminClient } from "@/lib/seo/shopify-seo";
import { loadAuditOverview } from "@/lib/seo/store";
import { stopCodeOf, STOP_MESSAGES, type StopCode } from "@/lib/seo/storefront-messages";
import { CATEGORY_ORDER, type Category } from "@/lib/seo/types";
import { getSuggestionState } from "@/lib/suggestions";
import { SEO_SCOPE_KEY, seoInput } from "@/lib/suggestions/scopes/seo";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "SEO" };

/** Shows the saved audit only. Nothing is fetched from the site until someone presses Run audit. */
export default async function SeoPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category: rawCategory } = await searchParams;
  const category = CATEGORY_ORDER.find((c) => c === rawCategory) ?? null;
  const cfg = readSeoConfig();
  const supabase = await createClient();
  const overview = await loadAuditOverview(supabase);

  const header = (actions?: React.ReactNode) => (
    <PageHeader
      eyebrow="SEO"
      title="Site audit"
      description={
        cfg.ok
          ? `Checks ${cfg.siteUrl} for search problems: up to ${cfg.maxPages} pages, its robots.txt and sitemap. It runs only when you press the button, and costs nothing.`
          : "Checks the store for search problems, page by page."
      }
      actions={actions}
    />
  );

  if (!overview.ok && overview.missing) {
    return (
      <div>
        {header()}
        <SeoTabs current="/seo" />
        <div data-testid="seo-missing">
          <Banner tone="info" role="status">
            {overview.message}
          </Banner>
        </div>
      </div>
    );
  }

  if (!cfg.ok) {
    return (
      <div>
        {header()}
        <SeoTabs current="/seo" />
        <SeoSetup title="The site audit isn't set up yet" testId="seo-not-set-up">
          <p>{cfg.message}</p>
          <p>
            Use the store&apos;s public address, for example <code className="kbd">https://www.yourstore.com</code>. Optional:{" "}
            <code className="kbd">SEO_MAX_PAGES</code> (default 40, at most 150).
          </p>
        </SeoSetup>
      </div>
    );
  }

  if (!overview.ok) {
    return (
      <div>
        {header()}
        <SeoTabs current="/seo" />
        <Banner tone="error" role="alert">
          Couldn&apos;t load the audit: {overview.message}
        </Banner>
      </div>
    );
  }

  const { latest, previous, history, running } = overview.data;
  // The newest run stopped at the storefront password: say so plainly, above any older results.
  const stop = !running && history[0]?.status === "failed" ? stopCodeOf(history[0].error) : null;
  const diff = latest && previous ? diffAudits(previous.issues, latest.issues) : null;
  // Saved suggestions only (reads the table and compares hashes; never calls a model).
  const { data: auth } = await supabase.auth.getUser();
  const suggestions = latest
    ? await getSuggestionState(supabase, "seo", SEO_SCOPE_KEY, { userId: auth.user?.id ?? null, input: seoInput(latest) })
    : null;

  // The fix list reads the database only. The one outside read is the Shopify app's granted scopes (Admin API,
  // cached for a minute), so the page can show Fix buttons or say exactly which scopes to add.
  const fixes = latest ? await loadFixListData(supabase, latest) : null;
  let access: FixAccess = { kind: "not_connected" };
  const shopify = latest ? liveAdminClient() : null;
  if (shopify) {
    const granted = await cachedScopes(shopify);
    access = granted ? { kind: "ok", granted, missing: missingFixScopes(granted) } : { kind: "unknown" };
  }

  return (
    <div>
      {header(<AuditRunner initial={running} hasResults={Boolean(latest)} />)}
      <SeoTabs current="/seo" />
      {stop ? <StorefrontStop code={stop} /> : null}
      {latest ? (
        <>
          <ScoreCard audit={latest} />
          {suggestions ? (
            <SuggestionsPanel
              scope="seo"
              scopeKey={SEO_SCOPE_KEY}
              initial={suggestions}
              aiConfigured={isAiConfigured()}
              aiNotConnectedMessage={AI_NOT_CONNECTED_MESSAGE}
              intro="What to fix first for search, from the latest audit's scores and issues only."
              busyText="Reading the audit and writing suggestions…"
              className="mt-8"
            />
          ) : null}
          <section aria-labelledby="site-title" className="mt-10">
            <SectionHeading id="site-title" title="Site checks" />
            <SiteChecks audit={latest} />
          </section>
          {fixes ? (
            <FixList
              rows={fixes.rows}
              category={category as Category | null}
              ticks={fixes.ticks}
              ready={fixes.ready}
              drafts={fixes.drafts}
              changes={fixes.changes}
              access={access}
              aiConfigured={isAiConfigured()}
              setupMessage={FIX_SETUP_MESSAGE}
            />
          ) : null}
          {diff && previous ? <DiffPanel diff={diff} previousDate={previous.started_at} /> : null}
          <IssueList audit={latest} category={category as Category | null} />
          <History runs={history} />
        </>
      ) : stop ? null : (
        <SeoSetup title="No audit yet" testId="seo-no-audit">
          <p>Press Run audit to check the site. It takes a minute or two; keep the page open while it runs.</p>
        </SeoSetup>
      )}
    </div>
  );
}

const STOP_TITLES: Record<StopCode, string> = {
  password_needed: "The store is password protected",
  password_rejected: "The storefront password was not accepted",
  sign_in_failed: "Couldn't get past the storefront password",
};

/** Why the newest run stopped before auditing, and what to do. Never shows the password itself. */
function StorefrontStop({ code }: { code: StopCode }) {
  return (
    <section className="card mb-8 p-5 sm:p-6" role="status" data-testid={`seo-${code.replace(/_/g, "-")}`} aria-labelledby="stop-title">
      <h2 id="stop-title" className="text-[1.0625rem] font-semibold tracking-[-0.02em]">
        {STOP_TITLES[code]}
      </h2>
      <p className="mt-2 max-w-2xl text-[0.875rem] leading-relaxed text-fg-2">{STOP_MESSAGES[code]}</p>
      {code !== "sign_in_failed" ? (
        <ol className="mt-4 max-w-2xl list-decimal space-y-1.5 pl-5 text-[0.8125rem] leading-relaxed text-fg-2">
          <li>
            In Shopify, open Online Store, Preferences and copy the storefront password (the one you give visitors, not your
            admin password).
          </li>
          <li>
            In Vercel, open the project&apos;s Settings, Environment Variables and {code === "password_needed" ? "add" : "update"}{" "}
            <code className="kbd">SEO_STOREFRONT_PASSWORD</code> with it.
          </li>
          <li>Redeploy, then press Run audit again. The results will be marked pre-launch.</li>
        </ol>
      ) : null}
      <p className="mt-4 text-[0.75rem] text-muted">
        The password is used only by the server to sign in to your own store, the same way a visitor does. It is never saved or
        shown here.
      </p>
    </section>
  );
}
