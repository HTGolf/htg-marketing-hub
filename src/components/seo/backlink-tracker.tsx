"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { addBacklinks, deleteBacklink, saveTracker } from "@/app/(app)/seo/actions";
import { PlusIcon, RefreshIcon, TrashIcon } from "@/components/ui/icons";
import { Banner, SectionHeading } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { formatShortDate, formatTimestamp } from "@/lib/format";
import { PRESS_STATUSES, effectiveDofollow, pressTotals, type BacklinkRow, type PressRelease } from "@/lib/seo/press";

const CHECK_LABEL: Record<BacklinkRow["check_status"], { label: string; tone: string }> = {
  unchecked: { label: "Not checked", tone: "neutral" },
  live: { label: "Live", tone: "good" },
  no_link: { label: "Link removed", tone: "warn" },
  gone: { label: "Page gone", tone: "bad" },
  error: { label: "Couldn't load", tone: "warn" },
  refused: { label: "Not allowed", tone: "bad" },
};

/** Submission details and the backlinks it produced. Everything is entered by hand; only "Check links" fetches. */
export function BacklinkTracker({ release, backlinks, siteReady }: { release: PressRelease; backlinks: BacklinkRow[]; siteReady: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const addRef = useRef<HTMLFormElement>(null);
  const totals = pressTotals([release], backlinks);

  async function track(fd: FormData) {
    const r = await saveTracker(release.id, fd);
    if (r.error) return setError(r.error);
    setError(null);
    toast.success("Submission details saved");
    router.refresh();
  }
  async function add(fd: FormData) {
    const r = await addBacklinks(release.id, fd);
    if (r.error) return setLinkError(r.error + (r.skipped?.length ? ` Skipped: ${r.skipped.join(" · ")}` : ""));
    setLinkError(r.skipped?.length ? `Added ${r.added}. Skipped lines without an https link: ${r.skipped.join(" · ")}` : null);
    addRef.current?.reset();
    setBulkOpen(false);
    toast.success(r.added === 1 ? "Link added" : `${r.added} links added`);
    router.refresh();
  }
  async function check() {
    setChecking(true);
    const res = await fetch(`/api/seo/press/${release.id}/check-links`, { method: "POST" }).catch(() => null);
    setChecking(false);
    const body = await res?.json().catch(() => null);
    if (!res || !res.ok) return setLinkError(typeof body?.error === "string" ? body.error : "Couldn't check the links.");
    setLinkError(null);
    toast.success("Links checked");
    router.refresh();
  }
  async function remove(id: string) {
    const r = await deleteBacklink(release.id, id);
    if (r.error) return toast.error(r.error);
    router.refresh();
  }

  return (
    <div className="space-y-8" data-testid="tracker">
      <section aria-labelledby="submission-title">
        <SectionHeading id="submission-title" title="Submission" aside="Submitted by you on BrandPush" />
        <form key={release.updated_at} action={track} className="card grid gap-4 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-5" data-testid="tracker-form">
          <div>
            <label htmlFor="status" className="label">
              Status
            </label>
            <select id="status" name="status" defaultValue={release.status} className="field capitalize">
              {PRESS_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s[0].toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="submitted_on" className="label">
              Date submitted
            </label>
            <input id="submitted_on" name="submitted_on" type="date" defaultValue={release.submitted_on ?? ""} className="field" />
          </div>
          <div>
            <label htmlFor="cost_usd" className="label">
              Cost (USD)
            </label>
            <input id="cost_usd" name="cost_usd" inputMode="decimal" defaultValue={release.cost_usd ?? ""} className="field tabular-nums" placeholder="0.00" />
          </div>
          <div>
            <label htmlFor="package_name" className="label">
              Package
            </label>
            <input id="package_name" name="package_name" defaultValue={release.package_name} maxLength={200} className="field" placeholder="e.g. Basic" />
          </div>
          <div>
            <label htmlFor="report_url" className="label">
              Report link
            </label>
            <input id="report_url" name="report_url" defaultValue={release.report_url} maxLength={1000} className="field" placeholder="https://" />
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-5">
            <button className="btn-primary">Save submission</button>
            {release.report_url ? (
              <a href={release.report_url} target="_blank" rel="noopener noreferrer" className="btn-link">
                Open report
              </a>
            ) : null}
            {error ? (
              <p role="alert" className="text-[0.8125rem] text-bad">
                {error}
              </p>
            ) : null}
          </div>
        </form>
      </section>

      <section aria-labelledby="links-title">
        <SectionHeading
          id="links-title"
          title="Backlinks"
          aside={
            <span data-testid="link-totals">
              {totals.live} live · {totals.dofollow} followed · {totals.links} total
            </span>
          }
        />
        <div className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-secondary" onClick={check} disabled={checking || !backlinks.length || !siteReady} data-testid="check-links">
              <RefreshIcon size={15} className={checking ? "animate-spin" : ""} />
              {checking ? "Checking…" : "Check links"}
            </button>
            <p className="text-[0.75rem] text-muted">
              {siteReady
                ? "Opens each page (public https sites only) and looks for a link to your store and whether it is nofollow or sponsored."
                : "Set SEO_SITE_URL first so the check knows which site to look for."}
            </p>
          </div>
          {linkError ? (
            <div className="mt-3">
              <Banner tone="error" role="alert">
                {linkError}
              </Banner>
            </div>
          ) : null}
          {backlinks.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-[0.8125rem]" data-testid="backlinks">
                <thead className="text-muted">
                  <tr className="border-b border-line">
                    <th className="py-2 pr-3 font-medium">Page</th>
                    <th className="py-2 pr-3 font-medium">Outlet</th>
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Followed</th>
                    <th className="py-2 pr-3 font-medium">Last check</th>
                    <th className="py-2 font-medium">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {backlinks.map((b) => {
                    const c = CHECK_LABEL[b.check_status];
                    const follow = effectiveDofollow(b);
                    return (
                      <tr key={b.id} className="border-b border-line align-top last:border-0" data-testid="backlink" data-status={b.check_status}>
                        <td className="max-w-[16rem] py-2.5 pr-3">
                          <a href={b.url} target="_blank" rel="noopener noreferrer nofollow" className="block truncate text-fg-2 hover:text-fg">
                            {b.url}
                          </a>
                        </td>
                        <td className="py-2.5 pr-3 text-fg-2">{b.outlet || "–"}</td>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-muted">{b.found_on ? formatShortDate(b.found_on) : "–"}</td>
                        <td className="py-2.5 pr-3 text-fg-2 capitalize" data-testid="dofollow">
                          {follow}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="chip" data-tone={c.tone}>
                            {c.label}
                          </span>
                          {b.check_detail ? <p className="mt-1 text-muted">{b.check_detail}</p> : null}
                          {b.checked_at ? <p className="text-[0.75rem] text-faint">{formatTimestamp(b.checked_at)}</p> : null}
                        </td>
                        <td className="py-2.5 text-right">
                          <button type="button" className="btn-quiet btn-sm px-2" aria-label={`Remove ${b.url}`} onClick={() => remove(b.id)}>
                            <TrashIcon size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-[0.8125rem] text-muted">No links yet. Add them from the BrandPush report once the release is published.</p>
          )}

          <form ref={addRef} action={add} className="mt-5 border-t border-line pt-5" data-testid="add-backlink">
            {bulkOpen ? (
              <div>
                <label htmlFor="bulk" className="label">
                  Paste links, one per line: address, outlet, date (YYYY-MM-DD), followed (yes/no)
                </label>
                <textarea id="bulk" name="bulk" rows={5} className="field font-mono text-[0.8125rem]" placeholder={"https://news.example.com/story, Example News, 2026-12-01, no"} />
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_9.5rem_8rem]">
                <div>
                  <label htmlFor="bl-url" className="label">
                    Page address
                  </label>
                  <input id="bl-url" name="url" className="field" placeholder="https://" required />
                </div>
                <div>
                  <label htmlFor="bl-outlet" className="label">
                    Outlet
                  </label>
                  <input id="bl-outlet" name="outlet" className="field" maxLength={200} />
                </div>
                <div>
                  <label htmlFor="bl-date" className="label">
                    Date
                  </label>
                  <input id="bl-date" name="found_on" type="date" className="field" />
                </div>
                <div>
                  <label htmlFor="bl-follow" className="label">
                    Followed?
                  </label>
                  <select id="bl-follow" name="dofollow" className="field" defaultValue="unknown">
                    <option value="unknown">Unknown</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </div>
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button className="btn-ghost">
                <PlusIcon size={15} />
                {bulkOpen ? "Add all" : "Add link"}
              </button>
              <button type="button" className="btn-quiet" onClick={() => setBulkOpen((o) => !o)} data-testid="toggle-bulk">
                {bulkOpen ? "Add one at a time" : "Paste several"}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
