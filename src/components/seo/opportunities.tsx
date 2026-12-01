"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DownloadIcon, PencilIcon } from "@/components/ui/icons";
import { SectionHeading } from "@/components/ui/page-header";
import { canWrite, FIELD_LABELS, type FixAccess, type FixField } from "@/lib/seo/fix-targets";
import { OPPORTUNITY_LABELS, type Opportunity, type OpportunityKind } from "@/lib/seo/opportunities";
import type { OpportunityState } from "@/lib/seo/opportunities-load";
import { FixPanel, type FixPanelRow } from "./fix-panel";

const KIND_TONE: Record<OpportunityKind, string> = { close_to_top: "good", low_ctr: "warn", meta_issue: "bad" };
const FIX_LABEL: Record<FixField, string> = { seo_title: "Fix title", seo_description: "Fix description", image_alt: "Fix alt text" };

const pct = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
const num = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * Keyword opportunities: rows from plain rules over Search Console and the latest audit (no AI). A row on a
 * Shopify product, collection, page or blog post gets Fix buttons that open the same Fix panel as the fix list,
 * with the query as the target keyword. Nothing changes in the store until someone presses Approve there.
 */
export function Opportunities({
  state,
  opportunities,
  rangeLabel,
  access,
  aiConfigured,
}: {
  state: OpportunityState;
  opportunities: Opportunity[];
  rangeLabel: string;
  access: FixAccess;
  aiConfigured: boolean;
}) {
  const router = useRouter();
  const [panel, setPanel] = useState<FixPanelRow | null>(null);
  const granted = access.kind === "ok" ? access.granted : null;

  return (
    <section aria-labelledby="opps-title" className="mt-8" data-testid="opportunities" data-state={state}>
      <SectionHeading
        id="opps-title"
        title="Opportunities"
        aside={
          state === "ok" ? (
            <a className="btn-ghost btn-sm" href="/api/seo/fix-list" download data-testid="opps-download">
              <DownloadIcon size={15} />
              Download with the fix list
            </a>
          ) : undefined
        }
      />
      {state !== "ok" ? (
        <div className="card p-5 sm:p-6" data-testid="opps-empty">
          <p className="text-[0.9375rem] leading-relaxed text-fg">
            {state === "none"
              ? `Nothing stands out in the ${rangeLabel}: no query is close to the top with enough impressions, no listing gets far fewer clicks than usual for its position, and no page Google shows has a title or description problem.`
              : state === "unavailable"
                ? "Keyword opportunities appear once Search Console is connected (see above) and Google has search data for the store."
                : "Keyword opportunities appear once Google has search data for the store. Before launch Google has almost none, so this list stays empty for now."}
          </p>
          <p className="mt-2 max-w-2xl text-[0.875rem] leading-relaxed text-fg-2">
            The fix list from the site audit works today: titles, descriptions and alt text you can fix right away, without any Google data.
          </p>
          <p className="mt-3">
            <Link href="/seo#fix-title" className="link-arrow" data-testid="opps-to-fix-list">
              Open the fix list
            </Link>
          </p>
        </div>
      ) : (
        <>
          <p className="mb-3 max-w-3xl px-0.5 text-[0.8125rem] leading-relaxed text-muted">
            From the {rangeLabel}, by plain rules (no AI): queries at about positions 4 to 20 with real impressions, listings that get far fewer
            clicks than is typical for their position (a rough guide), and pages Google shows whose latest audit found a title or description
            problem. Most impressions first.
          </p>
          <ol className="space-y-2" data-testid="opps-rows">
            {opportunities.map((o) => {
              const fixes = o.fixes.filter((f) => granted && canWrite(granted, f.resource.type, f.field));
              return (
                <li
                  key={o.id}
                  className="card flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:px-5"
                  data-testid="opp-row"
                  data-kind={o.kind}
                  data-query={o.query ?? ""}
                  data-path={o.path ?? ""}
                  data-issue={o.issueCode ?? ""}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="chip" data-tone={KIND_TONE[o.kind]}>
                        {OPPORTUNITY_LABELS[o.kind]}
                      </span>
                      <span className="min-w-0 text-[0.9375rem] break-words text-fg">{o.query ? `“${o.query}”` : o.path}</span>
                    </div>
                    {o.query && o.path ? (
                      <p className="mt-1 text-[0.8125rem]">
                        <a href={o.page ?? undefined} target="_blank" rel="noopener noreferrer" className="break-all text-fg-2 hover:text-fg">
                          {o.path}
                        </a>
                      </p>
                    ) : null}
                    <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[0.75rem] text-muted tabular-nums" data-testid="opp-numbers">
                      <span>{num(o.clicks)} clicks</span>
                      <span>{num(o.impressions)} impressions</span>
                      <span>
                        CTR {pct(o.ctr)}
                        {o.expectedCtr != null ? ` (typical about ${pct(o.expectedCtr)})` : ""}
                      </span>
                      <span>Position {o.position.toFixed(1)}</span>
                    </p>
                    <p className="mt-2 text-[0.8125rem] leading-relaxed text-fg-2" data-testid="opp-why">
                      {o.why}
                    </p>
                    <p className="mt-1 text-[0.8125rem] leading-relaxed text-fg" data-testid="opp-help">
                      <span className="font-medium">What would help: </span>
                      {o.help}
                    </p>
                    {!o.fixes.length ? (
                      <p className="mt-1.5 text-[0.75rem] text-muted" data-testid="opp-no-fix">
                        {o.path
                          ? "This page isn't a product, collection, page or blog post, so change it in Shopify or the theme. It is on the downloadable fix list."
                          : "Google hasn't said which page shows for this query. It is on the downloadable fix list."}
                      </p>
                    ) : !fixes.length ? (
                      <p className="mt-1.5 text-[0.75rem] text-muted" data-testid="opp-no-scope">
                        {access.kind === "not_connected"
                          ? "Connect Shopify to fix this from here."
                          : "Fix needs Shopify write access; the Site audit tab lists the scopes to add."}
                      </p>
                    ) : null}
                  </div>
                  {fixes.length ? (
                    <div className="flex shrink-0 flex-row flex-wrap items-start gap-1.5 sm:w-40 sm:flex-col sm:items-stretch">
                      {fixes.map((f) => (
                        <button
                          key={f.field}
                          type="button"
                          className="btn-secondary btn-sm justify-center"
                          data-testid="opp-fix"
                          data-field={f.field}
                          aria-label={`${FIELD_LABELS[f.field]} for ${o.path}${o.query ? `, keyword ${o.query}` : ""}`}
                          onClick={() =>
                            setPanel({
                              pageUrl: o.pageUrl!,
                              path: o.path!,
                              field: f.field,
                              problem: OPPORTUNITY_LABELS[o.kind],
                              keyword: o.query,
                            })
                          }
                        >
                          <PencilIcon size={14} />
                          {FIX_LABEL[f.field]}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </>
      )}
      <FixPanel row={panel} aiConfigured={aiConfigured} onClose={() => setPanel(null)} onChanged={() => router.refresh()} />
    </section>
  );
}
