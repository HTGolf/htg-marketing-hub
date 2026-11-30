"use client";

import { AlertIcon, ArrowRightIcon, CheckIcon, CloseIcon } from "@/components/ui/icons";
import type { ChatItem } from "@/lib/assistant/types";

type Approval = Extract<ChatItem, { kind: "approval" }>;

function Value({ value, muted = false }: { value: string | null | undefined; muted?: boolean }) {
  if (value === null || value === undefined || value === "") return <span className="text-muted italic">empty</span>;
  return <span className={`break-words whitespace-pre-line ${muted ? "text-muted line-through decoration-line-strong" : "text-ink"}`}>{value}</span>;
}

function Outcome({ item, busy }: { item: Approval; busy: boolean }) {
  if (busy || (item.status === "approved" && item.result === null)) {
    return (
      <p role="status" className="flex items-center gap-2 text-[0.8125rem] text-muted">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" aria-hidden />
        Working on it…
      </p>
    );
  }
  switch (item.status) {
    case "approved":
      return (
        <p className="flex items-start gap-2 text-[0.8125rem] text-ok" data-testid="approval-outcome">
          <CheckIcon size={16} className="mt-px shrink-0" />
          <span>Approved and done.</span>
        </p>
      );
    case "failed":
      return (
        <p className="flex items-start gap-2 text-[0.8125rem] text-brand-strong" data-testid="approval-outcome">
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
      className={`overflow-hidden rounded-lg border bg-paper ${pending ? "border-line-strong shadow-[0_8px_24px_-18px_rgb(0_0_0/0.35)]" : "border-line"}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line bg-surface px-4 py-2.5">
        <h3 id={headingId} className="text-[0.8125rem] font-semibold text-ink">
          {summary.title}
          {summary.target ? <span className="font-normal text-muted">: {summary.target}</span> : null}
        </h3>
        {pending ? <span className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted uppercase">Needs your OK</span> : null}
      </header>

      {summary.lines.length > 0 ? (
        <dl className="divide-y divide-line">
          {summary.lines.map((line) => (
            <div key={line.label} className="grid gap-x-4 gap-y-0.5 px-4 py-2.5 text-[0.875rem] sm:grid-cols-[8.5rem_minmax(0,1fr)]">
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
        <p className="flex items-start gap-2 border-t border-warn-line bg-warn-soft px-4 py-2.5 text-[0.8125rem] text-warn">
          <AlertIcon size={16} className="mt-px shrink-0" />
          {summary.warning}
        </p>
      ) : null}

      <div className="border-t border-line px-4 py-3">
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
