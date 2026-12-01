"use client";

import { AlertIcon, ArrowRightIcon, CheckIcon, CloseIcon } from "@/components/ui/icons";
import type { ChatItem } from "@/lib/assistant/types";

type Approval = Extract<ChatItem, { kind: "approval" }>;

function Value({ value, muted = false }: { value: string | null | undefined; muted?: boolean }) {
  if (value === null || value === undefined || value === "") return <span className="text-muted italic">empty</span>;
  return <span className={`break-words whitespace-pre-line ${muted ? "text-muted line-through decoration-line-bright" : "font-medium text-fg"}`}>{value}</span>;
}

function Outcome({ item, busy }: { item: Approval; busy: boolean }) {
  if (busy || (item.status === "approved" && item.result === null)) {
    return (
      <p role="status" className="flex items-center gap-2 text-[0.8125rem] text-muted">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-hi shadow-[0_0_8px_var(--brand-glow)]" aria-hidden />
        Working on it…
      </p>
    );
  }
  switch (item.status) {
    case "approved":
      return (
        <p className="flex items-start gap-2 text-[0.8125rem] text-good" data-testid="approval-outcome">
          <CheckIcon size={16} className="mt-px shrink-0" />
          <span>Approved and done.</span>
        </p>
      );
    case "failed":
      return (
        <p className="flex items-start gap-2 text-[0.8125rem] text-bad" data-testid="approval-outcome">
          <AlertIcon size={16} className="mt-px shrink-0" />
          <span>Approved, but it didn&apos;t go through. {item.result ? item.result.replace(/^Could not [^:]+:\s*/, "") : ""}</span>
        </p>
      );
    case "declined":
      return (
        <p className="flex items-center gap-2 text-[0.8125rem] text-muted" data-testid="approval-outcome">
          <CloseIcon size={16} className="shrink-0" />
          Declined. Nothing changed.
        </p>
      );
    case "skipped":
      return (
        <p className="text-[0.8125rem] text-muted" data-testid="approval-outcome">
          Not approved. Nothing changed.
        </p>
      );
    default:
      return null;
  }
}

/** A proposed change: exactly what will happen, field by field, and Approve / Decline. */
export function ApprovalCard({
  item,
  busy,
  disabled,
  onDecide,
}: {
  item: Approval;
  busy: boolean;
  disabled: boolean;
  onDecide: (id: string, action: "approve" | "decline") => void;
}) {
  const { summary } = item;
  const pending = item.status === "pending" && !busy;
  const headingId = `approval-${item.id}`;
  return (
    <section
      aria-labelledby={headingId}
      data-testid="approval-card"
      data-call-id={item.id}
      data-status={item.status}
      className={`card relative overflow-hidden ${pending ? "border-brand-line shadow-[var(--shadow-panel),0_0_0_4px_var(--brand-wash)]" : ""}`}
    >
      {pending ? <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-hi to-transparent" /> : null}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line px-4 py-3 sm:px-5">
        <h3 id={headingId} className="text-[0.875rem] font-semibold text-fg">
          {summary.title}
          {summary.target ? <span className="font-normal text-fg-2">: {summary.target}</span> : null}
        </h3>
        {pending ? (
          <span className="inline-flex items-center gap-1.5 text-[0.6875rem] font-semibold tracking-[0.12em] text-brand-hi uppercase">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-brand-hi shadow-[0_0_8px_var(--brand-glow)]" />
            Needs your OK
          </span>
        ) : null}
      </header>

      {summary.lines.length > 0 ? (
        <dl className="divide-y divide-line">
          {summary.lines.map((line) => (
            <div key={line.label} className="grid gap-x-4 gap-y-0.5 px-4 py-3 text-[0.875rem] sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:px-5">
              <dt className="text-[0.8125rem] text-muted">{line.label}</dt>
              <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                {"from" in line ? (
                  <>
                    <Value value={line.from} muted />
                    <ArrowRightIcon size={14} className="shrink-0 self-center text-muted" />
                    <span className="sr-only">changes to</span>
                  </>
                ) : null}
                <Value value={line.to} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {summary.warning ? (
        <p className="flex items-start gap-2 border-t border-warn-line bg-warn-wash px-4 py-2.5 text-[0.8125rem] text-warn sm:px-5">
          <AlertIcon size={16} className="mt-px shrink-0" />
          {summary.warning}
        </p>
      ) : null}

      <div className="border-t border-line bg-sunken px-4 py-3 sm:px-5">
        {pending ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary btn-sm" disabled={disabled} onClick={() => onDecide(item.id, "approve")}>
              <CheckIcon size={16} />
              Approve
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={disabled} onClick={() => onDecide(item.id, "decline")}>
              Decline
            </button>
          </div>
        ) : (
          <Outcome item={item} busy={busy} />
        )}
      </div>
    </section>
  );
}
