import Link from "next/link";
import { NewPressForm } from "@/components/seo/new-press-form";
import { SeoTabs } from "@/components/seo/seo-tabs";
import { ArrowRightIcon } from "@/components/ui/icons";
import { Banner, PageHeader, SectionHeading } from "@/components/ui/page-header";
import { formatShortDate, formatUsd } from "@/lib/format";
import { pressTotals, type BacklinkRow, type PressRelease } from "@/lib/seo/press";
import { listPress } from "@/lib/seo/press-data";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Press and backlinks · SEO" };

const STATUS_TONE = { draft: "neutral", submitted: "warn", published: "good" } as const;

export default async function PressPage() {
  const supabase = await createClient();
  const [press, { data: items }] = await Promise.all([
    listPress(supabase),
    supabase.from("marketing_items").select("id,title").order("updated_at", { ascending: false }).limit(200),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="SEO"
        title="Press and backlinks"
        description="Draft press releases here, submit them to BrandPush yourself, then track where they were published and which links still work."
      />
      <SeoTabs current="/seo/press" />
      {!press.ok ? (
        <div data-testid={press.missing ? "seo-missing" : undefined}>
          <Banner tone={press.missing ? "info" : "error"} role={press.missing ? "status" : "alert"}>
            {press.message}
          </Banner>
        </div>
      ) : (
        <>
          <Totals releases={press.data.releases} backlinks={press.data.backlinks} />
          <p className="mt-3 max-w-3xl text-[0.8125rem] leading-relaxed text-muted" data-testid="press-note">
            A note on paid press: placements bought through distribution services are usually marked sponsored or nofollow, and how much
            they help rankings is uncertain. They can still bring brand mentions and some referral visits.
          </p>
          <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <section aria-labelledby="releases-title">
              <SectionHeading id="releases-title" title="Releases" />
              {press.data.releases.length ? (
                <ul className="space-y-2" data-testid="press-list">
                  {press.data.releases.map((r) => {
                    const links = press.data.backlinks.filter((b) => b.press_id === r.id);
                    return (
                      <li key={r.id}>
                        <Link href={`/seo/press/${r.id}`} className="card flex items-center gap-4 p-4 transition-colors hover:border-line-strong sm:p-5">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-fg">{r.headline || r.topic || "Untitled release"}</p>
                            <p className="mt-1 text-[0.8125rem] text-muted">
                              {links.length} link{links.length === 1 ? "" : "s"}
                              {r.cost_usd !== null ? ` · ${formatUsd(Number(r.cost_usd))}` : ""}
                              {r.submitted_on ? ` · submitted ${formatShortDate(r.submitted_on)}` : ""}
                            </p>
                          </div>
                          <span className="chip capitalize" data-tone={STATUS_TONE[r.status]}>
                            {r.status}
                          </span>
                          <ArrowRightIcon size={16} className="text-muted" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="card px-5 py-6 text-[0.875rem] text-muted">No releases yet. Start one on the right.</p>
              )}
            </section>
            <section aria-labelledby="new-title">
              <SectionHeading id="new-title" title="New release" />
              <NewPressForm items={(items ?? []) as { id: string; title: string }[]} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Totals({ releases, backlinks }: { releases: PressRelease[]; backlinks: BacklinkRow[] }) {
  const t = pressTotals(releases, backlinks);
  const tiles = [
    { label: "Live links", value: String(t.live), hint: `of ${t.links} tracked`, id: "live" },
    { label: "Followed (dofollow)", value: String(t.dofollow), hint: "checked or entered", id: "dofollow" },
    { label: "Total spend", value: formatUsd(t.spend), hint: `${releases.length} release${releases.length === 1 ? "" : "s"}`, id: "spend" },
  ];
  return (
    <dl className="well grid grid-cols-3 divide-x divide-line" data-testid="press-totals">
      {tiles.map((x) => (
        <div key={x.id} className="px-3 py-4 sm:px-5" data-testid={`total-${x.id}`}>
          <dt className="eyebrow">{x.label}</dt>
          <dd className="num mt-2 text-[1.5rem] leading-none sm:text-[2rem]">{x.value}</dd>
          <dd className="mt-1.5 text-[0.75rem] text-muted">{x.hint}</dd>
        </div>
      ))}
    </dl>
  );
}
