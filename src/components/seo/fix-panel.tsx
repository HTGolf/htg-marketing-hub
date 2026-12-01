"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckIcon, ExternalIcon, RefreshIcon, SparkIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { Banner } from "@/components/ui/page-header";
import { cleanValue, lengthGuide } from "@/lib/seo/fix-length";
import { FIELD_LABELS, RESOURCE_LABELS, type FixField, type ResourceType } from "@/lib/seo/fix-targets";
import type { ChangeView } from "@/lib/seo/fix-service";
import { errorOf, LengthMeter, newKey, postJson } from "./fix-shared";

export interface FixPanelRow {
  pageUrl: string;
  path: string;
  field: FixField;
  problem: string;
  /** Opened from a keyword opportunity: the search query to aim for, shown and passed to Draft (only when pressed). */
  keyword?: string | null;
}

interface Target {
  type: ResourceType;
  id: string;
  title: string;
  handle: string;
  seoTitle: string;
  seoDescription: string;
  images: { id: string; alt: string; url: string | null }[];
}
type DraftBody = { text?: string; alts?: Record<string, string> };

type Load =
  | { phase: "loading" }
  | { phase: "error"; message: string; code: string | null; missingScopes: string[] }
  | { phase: "ready"; target: Target };

/** One editable value: the field itself (title, description) or one image's alt text. */
interface Slot {
  id: string;
  imageId: string | null;
  current: string;
  url?: string | null;
}

function slotsOf(t: Target, field: FixField): Slot[] {
  if (field === "seo_title") return [{ id: field, imageId: null, current: t.seoTitle }];
  if (field === "seo_description") return [{ id: field, imageId: null, current: t.seoDescription }];
  return t.images.map((i) => ({ id: i.id, imageId: i.id, current: i.alt, url: i.url }));
}

const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/**
 * The Fix panel: the live value from Shopify beside an editable proposal with length guidance, an optional AI
 * draft (on click only), and Approve. Nothing changes in the store until Approve. An applied change shows Undo,
 * which asks for confirmation first. Each Approve and Undo carries its own idempotency key, kept for a retry of the
 * same click (a network failure) and replaced once the server has answered.
 */
export function FixPanel({
  row,
  aiConfigured,
  onClose,
  onChanged,
}: {
  row: FixPanelRow | null;
  aiConfigured: boolean;
  onClose: () => void;
  onChanged: (change: ChangeView, undone?: ChangeView | null) => void;
}) {
  const [load, setLoad] = useState<Load>({ phase: "loading" });
  const [proposed, setProposed] = useState<Record<string, string>>({});
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "warn" | "error"; text: string } | null>(null);
  const [slotError, setSlotError] = useState<Record<string, string>>({});
  const [applied, setApplied] = useState<Record<string, ChangeView>>({});
  const [undone, setUndone] = useState<Record<string, ChangeView>>({});
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null);
  const keys = useRef<Record<string, string>>({});
  const field = row?.field ?? "seo_title";

  const fetchTarget = useCallback(
    async (keepProposed: boolean) => {
      if (!row) return;
      if (!keepProposed) setLoad({ phase: "loading" });
      const a = await postJson("/api/seo/fixes/target", { pageUrl: row.pageUrl, field: row.field });
      if (!a.ok) {
        setLoad({
          phase: "error",
          message: errorOf(a, "Couldn't read this page from Shopify."),
          code: typeof a.body.code === "string" ? a.body.code : null,
          missingScopes: Array.isArray(a.body.missingScopes) ? (a.body.missingScopes as string[]) : [],
        });
        return;
      }
      const target = a.body.target as Target;
      const saved = a.body.draft as { draft: DraftBody; at: string; by: string | null } | null;
      setLoad({ phase: "ready", target });
      if (!keepProposed) {
        const init: Record<string, string> = {};
        for (const s of slotsOf(target, row.field)) {
          init[s.id] = row.field === "image_alt" ? (saved?.draft.alts?.[s.id] ?? s.current) : (saved?.draft.text ?? s.current);
        }
        setProposed(init);
        if (saved) setDraftNote(`Saved AI draft from ${ago(saved.at)}${saved.by ? ` by ${saved.by}` : ""}. Edit it before you approve.`);
      }
    },
    [row],
  );

  useEffect(() => {
    if (!row) return;
    const t = setTimeout(() => {
      setProposed({});
      setDraftNote(null);
      setNotice(null);
      setSlotError({});
      setApplied({});
      setUndone({});
      setConfirmUndo(null);
      keys.current = {};
      void fetchTarget(false);
    }, 0);
    return () => clearTimeout(t);
  }, [row, fetchTarget]);

  async function draft(fresh: boolean) {
    if (!row) return;
    setBusy("draft");
    setNotice(null);
    const a = await postJson("/api/seo/fixes/draft", {
      pageUrl: row.pageUrl,
      field: row.field,
      ...(fresh ? { fresh: true } : {}),
      ...(row.keyword ? { keyword: row.keyword } : {}),
    });
    setBusy(null);
    if (!a.ok) {
      setNotice({ tone: "error", text: errorOf(a, "Couldn't draft this. Try again, or write it yourself.") });
      return;
    }
    const d = a.body.draft as DraftBody;
    setProposed((p) => {
      const next = { ...p };
      if (row.field === "image_alt") for (const [id, alt] of Object.entries(d.alts ?? {})) next[id] = alt;
      else next[row.field] = d.text ?? "";
      return next;
    });
    setDraftNote(
      a.body.saved
        ? `Saved AI draft from ${ago(String(a.body.at))} (no new AI call, the page hasn't changed). Edit it before you approve.`
        : "Drafted by AI just now from the page's own content. Edit it before you approve.",
    );
  }

  async function approve(slot: Slot) {
    if (!row) return;
    setBusy(`apply:${slot.id}`);
    setSlotError((e) => ({ ...e, [slot.id]: "" }));
    setNotice(null);
    keys.current[slot.id] ??= newKey();
    const a = await postJson("/api/seo/fixes/apply", {
      pageUrl: row.pageUrl,
      field: row.field,
      imageId: slot.imageId,
      expected: slot.current,
      value: proposed[slot.id] ?? "",
      key: keys.current[slot.id],
    });
    setBusy(null);
    // A network failure keeps the key, so pressing again retries the same change instead of making a new one.
    if (a.status !== 0) delete keys.current[slot.id];
    if (a.ok) {
      const change = a.body.change as ChangeView;
      setApplied((m) => ({ ...m, [slot.id]: change }));
      setUndone((m) => {
        const next = { ...m };
        delete next[slot.id];
        return next;
      });
      onChanged(change);
      await fetchTarget(true);
      return;
    }
    // A second click of the same Approve while the first is still running: the first one's answer updates the panel.
    if (a.body.code === "duplicate" && a.status === 409 && !/failed/.test(errorOf(a, ""))) return;
    if (a.body.code === "stale") {
      setNotice({ tone: "warn", text: errorOf(a, "This changed in Shopify. The panel has been reloaded.") });
      await fetchTarget(true);
      return;
    }
    setSlotError((e) => ({ ...e, [slot.id]: errorOf(a, "Couldn't apply the change.") }));
  }

  async function undo(slot: Slot) {
    const change = applied[slot.id];
    if (!change) return;
    setBusy(`undo:${slot.id}`);
    setSlotError((e) => ({ ...e, [slot.id]: "" }));
    const k = `undo:${slot.id}`;
    keys.current[k] ??= newKey();
    const a = await postJson("/api/seo/fixes/undo", { changeId: change.id, key: keys.current[k] });
    setBusy(null);
    if (a.status !== 0) delete keys.current[k];
    setConfirmUndo(null);
    if (a.ok) {
      const u = a.body.change as ChangeView;
      setUndone((m) => ({ ...m, [slot.id]: u }));
      setApplied((m) => {
        const next = { ...m };
        delete next[slot.id];
        return next;
      });
      setProposed((p) => ({ ...p, [slot.id]: u.newValue }));
      onChanged(u, (a.body.original as ChangeView | null) ?? null);
      await fetchTarget(true);
      return;
    }
    if (a.body.code === "stale") await fetchTarget(true);
    setSlotError((e) => ({ ...e, [slot.id]: errorOf(a, "Couldn't undo the change.") }));
  }

  const title = row ? `Fix: ${FIELD_LABELS[row.field]}` : "Fix";
  const ready = load.phase === "ready" ? load.target : null;
  const slots = ready && row ? slotsOf(ready, row.field) : [];

  return (
    <Modal
      open={Boolean(row)}
      onClose={onClose}
      title={title}
      wide
      dismissible={!busy}
      testId="fix-panel"
      description={
        row ? (
          <span>
            {row.problem} ·{" "}
            <a href={row.pageUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-fg-2 hover:text-fg">
              {row.path}
              <ExternalIcon size={12} />
            </a>
          </span>
        ) : null
      }
      footer={
        <p className="text-[0.75rem] leading-relaxed text-muted">
          Nothing changes in the store until you press Approve. Every change is recorded with your name and can be undone.
        </p>
      }
    >
      {load.phase === "loading" ? (
        <p className="text-[0.875rem] text-muted" role="status" data-testid="fix-loading">
          Reading the current values from Shopify…
        </p>
      ) : load.phase === "error" ? (
        <div data-testid="fix-error" data-code={load.code ?? ""}>
          {load.code === "scope" ? (
            <ScopeHelp scopes={load.missingScopes} />
          ) : (
            <Banner tone={load.code === "setup" ? "info" : "error"} role="alert">
              {load.message}
            </Banner>
          )}
        </div>
      ) : ready && row ? (
        <div className="space-y-5" data-testid="fix-ready" data-resource={ready.type}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[0.8125rem] text-fg-2">
              <span className="chip mr-2" data-tone="neutral">
                {RESOURCE_LABELS[ready.type]}
              </span>
              {ready.title}
            </p>
            {aiConfigured ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-ghost btn-sm" onClick={() => draft(false)} disabled={Boolean(busy)} data-testid="fix-draft">
                  <SparkIcon size={15} className={busy === "draft" ? "animate-pulse" : undefined} />
                  {busy === "draft" ? "Drafting…" : "Draft with AI"}
                </button>
                {draftNote ? (
                  <button type="button" className="btn-quiet btn-sm" onClick={() => draft(true)} disabled={Boolean(busy)} data-testid="fix-redraft">
                    <RefreshIcon size={14} />
                    Draft again
                  </button>
                ) : null}
              </div>
            ) : (
              <span className="text-[0.75rem] text-muted">AI drafts are off: AI isn&apos;t connected.</span>
            )}
          </div>
          {row.keyword ? (
            <p className="text-[0.8125rem] text-fg-2" data-testid="fix-keyword">
              Target keyword: <span className="chip" data-tone="brand">{row.keyword}</span>
              <span className="text-muted"> · Use it naturally if it fits; Draft with AI takes it into account.</span>
            </p>
          ) : null}
          {draftNote ? (
            <p className="text-[0.75rem] text-muted" data-testid="fix-draft-note">
              {draftNote}
            </p>
          ) : null}
          {notice ? (
            <div data-testid="fix-notice">
              <Banner tone={notice.tone} role="alert">
                {notice.text}
              </Banner>
            </div>
          ) : null}
          {field === "image_alt" && !slots.length ? (
            <Banner tone="info" role="status">
              This {RESOURCE_LABELS[ready.type].toLowerCase()} has no images in Shopify that the hub can change. The images the audit
              found are probably theme images: add their alt text in Online Store, Themes, Customize.
            </Banner>
          ) : null}
          <ul className="space-y-4">
            {slots.map((slot) => (
              <SlotEditor
                key={slot.id}
                slot={slot}
                field={row.field}
                fallback={row.field === "seo_title" ? ready.title : null}
                value={proposed[slot.id] ?? ""}
                onChange={(v) => setProposed((p) => ({ ...p, [slot.id]: v }))}
                busy={busy}
                error={slotError[slot.id] || null}
                applied={applied[slot.id] ?? null}
                undone={undone[slot.id] ?? null}
                confirming={confirmUndo === slot.id}
                onApprove={() => approve(slot)}
                onAskUndo={() => setConfirmUndo(slot.id)}
                onCancelUndo={() => setConfirmUndo(null)}
                onUndo={() => undo(slot)}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </Modal>
  );
}

function SlotEditor({
  slot,
  field,
  fallback,
  value,
  onChange,
  busy,
  error,
  applied,
  undone,
  confirming,
  onApprove,
  onAskUndo,
  onCancelUndo,
  onUndo,
}: {
  slot: Slot;
  field: FixField;
  fallback: string | null;
  value: string;
  onChange: (v: string) => void;
  busy: string | null;
  error: string | null;
  applied: ChangeView | null;
  undone: ChangeView | null;
  confirming: boolean;
  onApprove: () => void;
  onAskUndo: () => void;
  onCancelUndo: () => void;
  onUndo: () => void;
}) {
  const g = lengthGuide(field, value);
  const same = cleanValue(value) === slot.current;
  const applying = busy === `apply:${slot.id}`;
  const undoing = busy === `undo:${slot.id}`;
  const inputId = `fix-${slot.id.replace(/[^a-z0-9]/gi, "-")}`;
  return (
    <li className="well p-4" data-testid="fix-slot" data-slot={slot.id}>
      <div className={`grid gap-4 ${slot.url ? "md:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)]" : "md:grid-cols-2"}`}>
        {slot.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={slot.url} alt="" className="h-24 w-24 rounded-md border border-line object-cover" loading="lazy" />
        ) : null}
        <div className="min-w-0">
          <p className="eyebrow mb-1.5">Now in Shopify</p>
          <p className="min-h-[2.75rem] rounded-md border border-line bg-panel px-3 py-2 text-[0.875rem] break-words text-fg-2" data-testid="fix-current">
            {slot.current || (
              <span className="text-muted">
                Not set{fallback ? ` (Shopify uses the name: “${fallback}”)` : field === "seo_description" ? " (Shopify uses the start of the description)" : ""}
              </span>
            )}
          </p>
          {slot.current ? <LengthMeter field={field} value={slot.current} /> : null}
        </div>
        <div className="min-w-0">
          <label htmlFor={inputId} className="eyebrow mb-1.5 block">
            Proposed
          </label>
          <textarea
            id={inputId}
            className="field min-h-[4.5rem] resize-y"
            rows={field === "seo_description" ? 4 : 2}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={Boolean(applied) || applying}
            data-testid="fix-proposed"
          />
          <LengthMeter field={field} value={value} testId="fix-length" />
        </div>
      </div>
      {error ? (
        <div className="mt-3" data-testid="fix-slot-error">
          <Banner tone="error" role="alert">
            {error}
          </Banner>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
        {applied ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-3" data-testid="fix-applied">
            <p className="flex items-center gap-2 text-[0.8125rem] text-good">
              <CheckIcon size={15} strokeWidth={2.4} />
              Applied in Shopify by {applied.by ?? "you"} {ago(applied.at)}. Was: “{applied.oldValue || "not set"}”.
            </p>
            {confirming ? (
              <span className="flex flex-wrap items-center gap-2" data-testid="fix-undo-confirm">
                <span className="text-[0.8125rem] text-fg-2">Put back “{applied.oldValue || "not set"}”?</span>
                <button type="button" className="btn-danger btn-sm" onClick={onUndo} disabled={undoing} data-testid="fix-undo-yes">
                  {undoing ? "Undoing…" : "Yes, undo"}
                </button>
                <button type="button" className="btn-quiet btn-sm" onClick={onCancelUndo} disabled={undoing}>
                  Cancel
                </button>
              </span>
            ) : (
              <button type="button" className="btn-ghost btn-sm" onClick={onAskUndo} disabled={Boolean(busy)} data-testid="fix-undo">
                Undo
              </button>
            )}
          </div>
        ) : (
          <>
            {undone ? (
              <p className="mr-auto text-[0.8125rem] text-fg-2" data-testid="fix-undone">
                Undone: back to “{undone.newValue || "not set"}”.
              </p>
            ) : null}
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={onApprove}
              disabled={Boolean(busy) || same || g.status === "too_long"}
              data-testid="fix-approve"
            >
              {applying ? "Applying…" : "Approve"}
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Missing write scopes: exactly which to add, and how. */
export function ScopeHelp({ scopes, testId = "fix-scope-help" }: { scopes: string[]; testId?: string }) {
  return (
    <div className="card p-5" data-testid={testId} role="status">
      <p className="font-medium text-fg">The Shopify app needs permission to make these changes</p>
      <p className="mt-2 text-[0.875rem] leading-relaxed text-fg-2">
        Add {scopes.length === 1 ? "this scope" : "these scopes"} to the app:{" "}
        {scopes.map((s, i) => (
          <span key={s}>
            {i ? ", " : ""}
            <code className="kbd">{s}</code>
          </span>
        ))}
        .
      </p>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[0.8125rem] leading-relaxed text-fg-2">
        <li>In the Shopify Dev Dashboard, open the HTG Marketing Hub app and its Versions page.</li>
        <li>Under Scopes, add the {scopes.length === 1 ? "scope" : "scopes"} above (keep the ones already there).</li>
        <li>Click Release to release a new app version.</li>
        <li>Approve the update on the store when Shopify asks (the app keeps its old permissions until then).</li>
      </ol>
      <p className="mt-3 text-[0.75rem] text-muted">Until then the hub never tries to change the store. The fix list and its instructions still work.</p>
    </div>
  );
}
