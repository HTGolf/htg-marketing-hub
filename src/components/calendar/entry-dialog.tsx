"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { deleteEntry, saveEntry } from "@/app/(app)/calendar/actions";
import { CloseIcon, TrashIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { calendarEntrySchema } from "@/lib/calendar-schema";
import type { CalendarEntryRow } from "@/lib/calendar";
import { CHANNELS, ENTRY_STATUSES } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import { ChannelDot } from "./channel";

export type DialogState = { mode: "new"; date: string } | { mode: "edit"; entry: CalendarEntryRow };

export interface LinkableItem {
  id: string;
  title: string;
}

type Field = "title" | "channel" | "start_date" | "end_date" | "status" | "notes" | "item_id";

/**
 * Side panel on desktop, full-height sheet on phones. Built on the native <dialog>, so focus is trapped,
 * Escape closes it and the page behind is inert while it is open.
 */
export function EntryDialog({
  state,
  items,
  onClose,
}: {
  state: DialogState | null;
  items: LinkableItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (state && dialog && !dialog.open) dialog.showModal();
  }, [state]);
  if (!state) return null;
  const key = state.mode === "edit" ? state.entry.id : `new-${state.date}`;
  return (
    <dialog
      ref={ref}
      aria-labelledby="entry-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        // A click on the backdrop lands on the <dialog> element itself.
        if (e.target === ref.current) ref.current?.close();
      }}
      className="fixed inset-0 m-0 hidden h-dvh max-h-none w-full max-w-none bg-surface-2 p-0 text-fg shadow-pop backdrop:bg-scrim backdrop:backdrop-blur-[6px] open:flex open:animate-fade-in open:flex-col sm:inset-y-0 sm:right-0 sm:left-auto sm:w-[28rem] sm:border-l sm:border-line-strong"
    >
      <EntryForm key={key} state={state} items={items} close={() => ref.current?.close()} />
    </dialog>
  );
}

function EntryForm({
  state,
  items,
  close,
}: {
  state: DialogState;
  items: LinkableItem[];
  close: () => void;
}) {
  const entry = state.mode === "edit" ? state.entry : null;
  const uid = useId();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [values, setValues] = useState({
    title: entry?.title ?? "",
    channel: entry?.channel ?? "",
    start_date: entry?.start_date ?? (state.mode === "new" ? state.date : ""),
    end_date: entry?.end_date ?? "",
    status: entry?.status ?? "Planned",
    notes: entry?.notes ?? "",
    item_id: entry?.item_id ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const set = (field: Field, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };
  const id = (f: Field) => `${uid}-${f}`;
  const err = (f: Field) =>
    errors[f] ? (
      <p id={`${id(f)}-err`} role="alert" className="mt-1.5 text-[0.8125rem] font-medium text-bad">
        {errors[f]}
      </p>
    ) : null;
  const aria = (f: Field) => (errors[f] ? { "aria-invalid": true, "aria-describedby": `${id(f)}-err` } : {});

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = calendarEntrySchema.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<Field, string>> = {};
      for (const issue of parsed.error.issues) {
        const f = issue.path[0] as Field;
        if (!next[f]) next[f] = issue.message;
      }
      setErrors(next);
      const first = Object.keys(next)[0] as Field | undefined;
      if (first) document.getElementById(id(first))?.focus();
      return;
    }
    start(async () => {
      const res = await saveEntry(values, entry?.id);
      if (res.error) {
        if (res.field) setErrors({ [res.field]: res.error });
        else setFormError(res.error);
        return;
      }
      toast.success(entry ? "Entry updated" : "Entry added");
      close();
    });
  }

  function remove() {
    if (!entry) return;
    start(async () => {
      const res = await deleteEntry(entry.id);
      if (res.error) {
        setFormError(res.error);
        setConfirming(false);
        return;
      }
      toast.success("Entry deleted");
      close();
    });
  }

  const linked = items.find((i) => i.id === values.item_id);

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
        <div>
          <p className="eyebrow">{entry ? "Calendar entry" : "New calendar entry"}</p>
          <h2 id="entry-dialog-title" className="mt-1.5 text-[1.5rem] leading-tight font-[650] tracking-[-0.03em]">
            {entry ? "Edit entry" : "Add to the calendar"}
          </h2>
        </div>
        <button
          type="button"
          onClick={close}
          className="-mt-1 -mr-2 flex h-10 w-10 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-2 hover:text-fg"
          aria-label="Close"
        >
          <CloseIcon size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
        <div>
          <label htmlFor={id("title")} className="label">
            Title
          </label>
          <input
            id={id("title")}
            className="field"
            value={values.title}
            onChange={(e) => set("title", e.target.value)}
            autoComplete="off"
            maxLength={140}
            placeholder="e.g. Junior Sets spring push"
            {...aria("title")}
          />
          {err("title")}
        </div>

        <div>
          <label htmlFor={id("channel")} className="label">
            Channel
          </label>
          <div className="relative">
            {values.channel ? (
              <ChannelDot channel={values.channel as (typeof CHANNELS)[number]} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
            ) : null}
            <select
              id={id("channel")}
              className={`field ${values.channel ? "pl-8" : ""}`}
              value={values.channel}
              onChange={(e) => set("channel", e.target.value)}
              {...aria("channel")}
            >
              <option value="" disabled>
                Choose a channel
              </option>
              {CHANNELS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          {err("channel")}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={id("start_date")} className="label">
              Start
            </label>
            <input
              id={id("start_date")}
              type="date"
              className="field"
              value={values.start_date}
              onChange={(e) => set("start_date", e.target.value)}
              {...aria("start_date")}
            />
            {err("start_date")}
          </div>
          <div>
            <label htmlFor={id("end_date")} className="label">
              End <span className="font-normal tracking-normal text-muted normal-case">(optional)</span>
            </label>
            <input
              id={id("end_date")}
              type="date"
              className="field"
              value={values.end_date}
              min={values.start_date || undefined}
              onChange={(e) => set("end_date", e.target.value)}
              {...aria("end_date")}
            />
            {err("end_date")}
          </div>
        </div>

        <div>
          <label htmlFor={id("status")} className="label">
            Status
          </label>
          <select id={id("status")} className="field" value={values.status} onChange={(e) => set("status", e.target.value)} {...aria("status")}>
            {ENTRY_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {err("status")}
        </div>

        <div>
          <label htmlFor={id("item_id")} className="label">
            Linked item <span className="font-normal tracking-normal text-muted normal-case">(optional)</span>
          </label>
          <select id={id("item_id")} className="field" value={values.item_id} onChange={(e) => set("item_id", e.target.value)} {...aria("item_id")}>
            <option value="">No linked item</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title}
              </option>
            ))}
          </select>
          {linked ? (
            <p className="hint">
              <Link href={`/items/${linked.id}`} className="btn-link text-[0.8125rem]">
                Open {linked.title}
              </Link>
            </p>
          ) : null}
          {err("item_id")}
        </div>

        <div>
          <label htmlFor={id("notes")} className="label">
            Notes <span className="font-normal tracking-normal text-muted normal-case">(optional)</span>
          </label>
          <textarea
            id={id("notes")}
            className="field"
            rows={4}
            value={values.notes}
            onChange={(e) => set("notes", e.target.value)}
            {...aria("notes")}
          />
          {err("notes")}
        </div>

        {formError ? (
          <p role="alert" className="rounded-lg border border-bad-line bg-bad-wash px-4 py-3 text-sm text-fg">
            {formError}
          </p>
        ) : null}
        {entry ? (
          <p className="text-[0.75rem] text-muted">
            {entry.end_date && entry.end_date !== entry.start_date
              ? `${formatDate(entry.start_date)} to ${formatDate(entry.end_date)}`
              : formatDate(entry.start_date)}
          </p>
        ) : null}
      </div>

      <footer className="border-t border-line bg-surface px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6">
        {confirming && entry ? (
          <div role="alertdialog" aria-labelledby={`${uid}-confirm`} className="space-y-3">
            <p id={`${uid}-confirm`} className="text-sm text-fg">
              Delete <span className="font-semibold">{entry.title}</span>? This cannot be undone.
            </p>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost flex-1" onClick={() => setConfirming(false)} disabled={pending} autoFocus>
                Keep entry
              </button>
              <button type="button" className="btn-danger flex-1" onClick={remove} disabled={pending}>
                {pending ? "Deleting…" : "Yes, delete"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? "Saving…" : entry ? "Save changes" : "Add entry"}
            </button>
            <button type="button" className="btn-quiet" onClick={close} disabled={pending}>
              Cancel
            </button>
            {entry ? (
              <button
                type="button"
                className="btn-quiet ml-auto text-bad hover:text-bad"
                onClick={() => setConfirming(true)}
                disabled={pending}
              >
                <TrashIcon size={16} />
                Delete
              </button>
            ) : null}
          </div>
        )}
      </footer>
    </form>
  );
}
