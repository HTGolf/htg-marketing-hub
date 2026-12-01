"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { CheckIcon, DownloadIcon, PencilIcon, SparkIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { Popover } from "@/components/ui/popover";
import { Banner, SectionHeading } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { MAX_DRAFT_BATCH } from "@/lib/seo/fix-draft";
import { TICK_LABELS, type FixRow, type TickState, type TickStatus } from "@/lib/seo/fix-list";
import type { ChangeView } from "@/lib/seo/fix-service";
import { canWrite, FIELD_LABELS, type FixAccess } from "@/lib/seo/fix-targets";
import { CATEGORY_LABELS, type Category, type Severity } from "@/lib/seo/types";
import { FixPanel, ScopeHelp, type FixPanelRow } from "./fix-panel";
import { errorOf, newKey, postJson } from "./fix-shared";

const SEVERITY_TONE: Record<Severity, string> = { critical: "bad", warning: "warn", info: "neutral" };
const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", warning: "Warning", info: "Info" };
const TICK_TONE: Record<TickStatus, string> = { pending: "neutral", still_present: "warn", fixed: "good", unconfirmed: "neutral" };
const SHOW_FIRST = 25;
const draftKey = (pageUrl: string, field: string) => `${pageUrl}|${field}`;

export function FixList({
  rows,
  category,
  ticks,
  ready,
  drafts,
  changes,
  access,
  aiConfigured,
  setupMessage,
}: {
  rows: FixRow[];
  category: Category | null;
  ticks: TickState[];
  ready: boolean;
  drafts: string[];
  changes: ChangeView[];
  access: FixAccess;
  aiConfigured: boolean;
  setupMessage: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [ticked, setTicked] = useState<Record<string, boolean>>(() => Object.fromEntries(ticks.map((t) => [t.key, true])));
  const tickByKey = useMemo(() => new Map(ticks.map((t) => [t.key, t])), [ticks]);
  const [showAll, setShowAll] = useState(false);
  const [panel, setPanel] = useState<FixPanelRow | null>(null);
  const [confirmDraftAll, setConfirmDraftAll] = useState(false);
  const [draftingAll, setDraftingAll] = useState(false);

  const open = rows.filter((r) => !r.expected && (!category || r.category === category));
  const expected = rows.filter((r) => r.expected && (!category || r.category === category));
  const visible = showAll ? open : open.slice(0, SHOW_FIRST);
  const granted = access.kind === "ok" ? access.granted : null;
  const fixable = (r: FixRow) => Boolean(r.fix && granted && canWrite(granted, r.fix.resource.type, r.fix.field));
  const draftSet = new Set(drafts);
  const toDraft = [
    ...new Map(
      visible.filter((r) => fixable(r) && !draftSet.has(draftKey(r.url, r.fix!.field))).map((r) => [draftKey(r.url, r.fix!.field), { pageUrl: r.url, field: r.fix!.field }]),
    ).values(),
  ];
  const batch = toDraft.slice(0, MAX_DRAFT_BATCH);
  const confirmed = ticks.filter((t) => t.status === "fixed");
  const stillThere = ticks.filter((t) => t.status === "still_present").length;
  const tickedCount = open.filter((r) => ticked[r.key]).length;

  async function toggle(r: FixRow, on: boolean) {
    setTicked((m) => ({ ...m, [r.key]: on }));
    const a = await postJson("/api/seo/fixes/tick", { code: r.code, pageUrl: r.url, on });
    if (!a.ok) {
      setTicked((m) => ({ ...m, [r.key]: !on }));
      toast.error(errorOf(a, "Couldn't save the tick."));
      return;
    }
    router.refresh();
  }

  async function draftAll() {
    setDraftingAll(true);
    const a = await postJson("/api/seo/fixes/draft-all", { confirmed: true, items: batch });
    setDraftingAll(false);
    setConfirmDraftAll(false);
    if (!a.ok) {
      toast.error(errorOf(a, "Couldn't draft these."));
      return;
    }
    const b = a.body as { drafted: number; reused: number; failed: number; stopped: string | null };
    const parts = [`${b.drafted} drafted`, b.reused ? `${b.reused} already saved` : "", b.failed ? `${b.failed} couldn't be drafted` : ""].filter(Boolean);
    if (b.stopped) toast.error(`${parts.join(", ")}. Stopped: ${b.stopped}`);
    else toast.success(`${parts.join(", ")}. Open Fix on each to review and approve.`);
    router.refresh();
  }

  return (
    <section aria-labelledby="fix-title" className="mt-10" data-testid="fix-list-section">
      <SectionHeading
        id="fix-title"
        title="Fix list"
        aside={
          <Popover
            label="Download fix list"
            triggerClassName="btn-ghost btn-sm"
            triggerContent={
              <>
                <DownloadIcon size={15} />
                Download fix list
              </>
            }
            testId="download-fix-list"
            panelClassName="w-[min(20rem,calc(100vw-2rem))]"
          >
            {(close) => (
              <div className="space-y-1 p-1.5 text-[0.875rem]">
                <a className="block rounded-md px-3 py-2 text-fg hover:bg-panel-2" href="/seo/fix-list/print" target="_blank" rel="noopener" onClick={close} data-testid="download-print">
                  Printable page
                  <span className="block text-[0.75rem] text-muted">Print it, or save it as a PDF from the print dialog</span>
                </a>
                <a className="block rounded-md px-3 py-2 text-fg hover:bg-panel-2" href="/api/seo/fix-list" download onClick={close} data-testid="download-csv">
                  Spreadsheet (CSV)
                  <span className="block text-[0.75rem] text-muted">Opens in Excel, Numbers or Google Sheets</span>
                </a>
              </div>
            )}
          </Popover>
        }
      />
      <div className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-[0.9375rem] text-fg" data-testid="fix-summary">
              {open.length ? `${open.length} thing${open.length === 1 ? "" : "s"} to fix${category ? ` in ${CATEGORY_LABELS[category]}` : ""}, most important first.` : "Nothing to fix here."}
            </p>
            <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted">
              Tick each one off when it&apos;s done; the next audit confirms it or shows it&apos;s still there. Titles, descriptions and alt text on
              products, collections, pages and blog posts can be changed right here with Fix. Everything else has instructions.
            </p>
            {ticks.length ? (
              <p className="mt-2 flex flex-wrap gap-1.5" data-testid="tick-summary">
                <span className="chip" data-tone="neutral">
                  {tickedCount} ticked
                </span>
                {confirmed.length ? (
                  <span className="chip" data-tone="good">
                    {confirmed.length} confirmed fixed
                  </span>
                ) : null}
                {stillThere ? (
                  <span className="chip" data-tone="warn">
                    {stillThere} still present
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
          {aiConfigured && granted && toDraft.length ? (
            <button type="button" className="btn-ghost btn-sm" onClick={() => setConfirmDraftAll(true)} disabled={!ready} data-testid="draft-all">
              <SparkIcon size={15} />
              Draft all ({batch.length})
            </button>
          ) : null}
        </div>
        <div className="mt-4 space-y-3">
          {!ready ? (
            <div data-testid="fix-setup">
              <Banner tone="info" role="status">
                {setupMessage}
              </Banner>
            </div>
          ) : null}
          {access.kind === "ok" && access.missing.length ? <ScopeHelp scopes={access.missing} testId="fix-scopes-missing" /> : null}
          {access.kind === "not_connected" ? (
            <p className="text-[0.8125rem] text-muted" data-testid="fix-shopify-off">
              Connect Shopify (see Connecting Shopify in the README) to fix titles, descriptions and alt text from here.
            </p>
          ) : null}
          {access.kind === "unknown" ? (
            <p className="text-[0.8125rem] text-muted" data-testid="fix-scopes-unknown">
              Couldn&apos;t read the Shopify app&apos;s permissions just now, so Fix buttons are hidden. Reload the page to try again.
            </p>
          ) : null}
        </div>
      </div>

      {open.length ? (
        <ol className="mt-3 space-y-2" data-testid="fix-rows">
          {visible.map((r) => {
            const t = tickByKey.get(r.key);
            const can = fixable(r);
            return (
              <li key={r.key} className="card flex gap-3 px-4 py-3.5 sm:px-5" data-testid="fix-row" data-code={r.code} data-path={r.path} data-ticked={ticked[r.key] ? "true" : "false"}>
                <input
                  type="checkbox"
                  className="mt-1 h-4.5 w-4.5 shrink-0 accent-brand"
                  checked={Boolean(ticked[r.key])}
                  disabled={!ready}
                  onChange={(e) => toggle(r, e.target.checked)}
                  aria-label={`Done: ${r.problem} on ${r.path}`}
                  data-testid="fix-tick"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="pill tabular-nums" title="Priority">
                      {r.priority}
                    </span>
                    <span className="chip" data-tone={SEVERITY_TONE[r.severity]}>
                      {SEVERITY_LABEL[r.severity]}
                    </span>
                    <span className={`text-[0.9375rem] ${ticked[r.key] ? "text-muted line-through" : "text-fg"}`}>{r.problem}</span>
                  </div>
                  <p className="mt-1 min-w-0 text-[0.8125rem]">
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="break-all text-fg-2 hover:text-fg">
                      {r.path}
                    </a>
                    {r.note ? <span className="text-muted"> · {r.note}</span> : null}
                  </p>
                  {t ? (
                    <p className="mt-1.5">
                      <span className="chip" data-tone={TICK_TONE[t.status]} data-testid="tick-status" data-status={t.status}>
                        {TICK_LABELS[t.status]}
                      </span>
                    </p>
                  ) : null}
                  <details className="mt-1.5 text-[0.8125rem]">
                    <summary className="cursor-pointer text-muted hover:text-fg-2">How to fix</summary>
                    <p className="mt-1.5 leading-relaxed text-fg-2">{r.howToFix}</p>
                  </details>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  {can ? (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => setPanel({ pageUrl: r.url, path: r.path, field: r.fix!.field, problem: r.problem })}
                      data-testid="fix-open"
                      aria-label={`Fix ${FIELD_LABELS[r.fix!.field]} on ${r.path}`}
                    >
                      <PencilIcon size={14} />
                      Fix
                    </button>
                  ) : null}
                  {can && draftSet.has(draftKey(r.url, r.fix!.field)) ? (
                    <span className="chip" data-tone="brand" data-testid="draft-saved">
                      Draft saved
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
      {open.length > visible.length ? (
        <button type="button" className="btn-quiet btn-sm mt-3" onClick={() => setShowAll(true)} data-testid="fix-show-all">
          Show all {open.length}
        </button>
      ) : null}

      {confirmed.length ? (
        <details className="card mt-4 p-4 sm:p-5" data-testid="fix-confirmed">
          <summary className="flex cursor-pointer items-center justify-between gap-3">
            <span className="font-medium text-fg">Confirmed fixed</span>
            <span className="chip" data-tone="good">
              {confirmed.length}
            </span>
          </summary>
          <ul className="mt-3 space-y-1.5 text-[0.8125rem]">
            {confirmed.map((t) => (
              <li key={t.key} className="flex items-start gap-2 text-fg-2">
                <CheckIcon size={14} className="mt-0.5 shrink-0 text-good" strokeWidth={2.4} />
                <span className="min-w-0 break-all">
                  {t.tick.page_url} <span className="text-muted">· {t.tick.issue_code.replace(/_/g, " ")}</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {expected.length ? (
        <div className="mt-6" data-testid="fix-expected">
          <p className="panel-title">Expected until launch: no action needed</p>
          <p className="mb-3 mt-1 max-w-2xl text-[0.8125rem] text-muted">
            The storefront password causes these on purpose. They go away when you launch; run the audit again afterwards to confirm.
          </p>
          <ul className="space-y-1.5">
            {expected.map((r) => (
              <li key={r.key} className="well flex flex-wrap items-center gap-2 px-4 py-2.5 text-[0.8125rem]" data-testid="fix-expected-row">
                <span className="text-fg-2">{r.problem}</span>
                <span className="text-muted">· {r.path}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {changes.length ? <ChangeLog changes={changes} canUndo={Boolean(granted)} /> : null}

      <FixPanel row={panel} aiConfigured={aiConfigured} onClose={() => setPanel(null)} onChanged={() => router.refresh()} />

      <Modal
        open={confirmDraftAll}
        onClose={() => setConfirmDraftAll(false)}
        title={`Draft ${batch.length} with AI?`}
        dismissible={!draftingAll}
        testId="draft-all-confirm"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => setConfirmDraftAll(false)} disabled={draftingAll}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={draftAll} disabled={draftingAll} data-testid="draft-all-yes">
              {draftingAll ? "Drafting…" : `Draft ${batch.length}`}
            </button>
          </div>
        }
      >
        <div className="space-y-2 text-[0.875rem] leading-relaxed text-fg-2">
          <p>
            This makes up to {batch.length} AI call{batch.length === 1 ? "" : "s"} (one per row, the lightest model, about a cent each), counted
            against the monthly spend cap.
            {toDraft.length > batch.length ? ` ${toDraft.length} rows on the list need a draft; this does the first ${batch.length}.` : ""}
          </p>
          <p>Drafts are saved and only fill the boxes in each Fix panel. Nothing changes in the store until someone approves each change.</p>
        </div>
      </Modal>
    </section>
  );
}

function ChangeLog({ changes, canUndo }: { changes: ChangeView[]; canUndo: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const keys = useRef<Record<string, string>>({});

  async function undo(c: ChangeView) {
    setBusy(c.id);
    keys.current[c.id] ??= newKey();
    const a = await postJson("/api/seo/fixes/undo", { changeId: c.id, key: keys.current[c.id] });
    setBusy(null);
    setConfirming(null);
    if (a.status !== 0) delete keys.current[c.id];
    if (a.ok) toast.success("Undone in Shopify.");
    else toast.error(errorOf(a, "Couldn't undo the change."));
    router.refresh();
  }

  return (
    <section aria-labelledby="changes-title" className="mt-8">
      <SectionHeading id="changes-title" title="Changes made from the hub" aside="Newest first" />
      <ul className="space-y-2" data-testid="fix-changes">
        {changes.map((c) => (
          <li key={c.id} className="card px-4 py-3 text-[0.8125rem] sm:px-5" data-testid="fix-change" data-status={c.status} data-action={c.action} data-undone={c.undoneAt ? "true" : "false"}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-fg">
                  {c.action === "undo" ? "Undo: " : ""}
                  {FIELD_LABELS[c.field]} · {c.resourceTitle ?? c.pageUrl}
                </p>
                <p className="mt-0.5 break-words text-fg-2">
                  “{c.oldValue || "not set"}” → “{c.newValue || "not set"}”
                </p>
                <p className="mt-0.5 text-muted">
                  {c.by ?? "Someone"} · {new Date(c.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                  {c.status === "failed" ? ` · Failed: ${c.error ?? "Shopify refused it"}` : c.status === "applying" ? " · In progress" : ""}
                  {c.undoneAt ? ` · Undone${c.undoneBy ? ` by ${c.undoneBy}` : ""}` : ""}
                </p>
              </div>
              {canUndo && c.action === "apply" && c.status === "applied" && !c.undoneAt ? (
                confirming === c.id ? (
                  <span className="flex flex-wrap items-center gap-2" data-testid="change-undo-confirm">
                    <span className="text-fg-2">Put back “{c.oldValue || "not set"}”?</span>
                    <button type="button" className="btn-danger btn-sm" onClick={() => undo(c)} disabled={busy === c.id} data-testid="change-undo-yes">
                      {busy === c.id ? "Undoing…" : "Yes, undo"}
                    </button>
                    <button type="button" className="btn-quiet btn-sm" onClick={() => setConfirming(null)}>
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setConfirming(c.id)} data-testid="change-undo">
                    Undo
                  </button>
                )
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
