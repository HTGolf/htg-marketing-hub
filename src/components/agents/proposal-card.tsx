"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertIcon, ArrowRightIcon, CheckIcon, CloseIcon } from "@/components/ui/icons";
import type { ActionView } from "@/lib/agents/types";
import { timeAgo } from "@/lib/format";

function Value({ value, muted = false }: { value: string | null | undefined; muted?: boolean }) {
  if (value === null || value === undefined || value === "") return <span className="text-muted italic">empty</span>;
  return <span className={`break-words whitespace-pre-line ${muted ? "text-muted line-through decoration-line-bright" : "font-medium text-fg"}`}>{value}</span>;
}

function Outcome({ action }: { action: ActionView }) {
  const who = action.decidedBy ? ` by ${action.decidedBy}` : "";
  switch (action.status) {
    case "approved":
      return (
        <p className="flex items-start gap-2 text-[0.8125rem] text-good" data-testid="proposal-outcome">
          <CheckIcon size={16} className="mt-px shrink-0" />
          <span>Approved{who} and done.</span>
        </p>
      );
    case "failed":
      return (
        <p className="flex items-start gap-2 text-[0.8125rem] text-bad" data-testid="proposal-outcome">
          <AlertIcon size={16} className="mt-px shrink-0" />
          <span>
            Approved{who}, but it didn&apos;t go through. {action.result ? action.result.replace(/^Could not [^:]+:\s*/, "") : ""}
          </span>
        </p>
      );
    case "dismissed":
      return (
        <p className="flex items-center gap-2 text-[0.8125rem] text-muted" data-testid="proposal-outcome">
          <CloseIcon size={16} className="shrink-0" />
          Dismissed{who}. Nothing changed.
        </p>
      );
    default:
      return null;
  }
}

/**
 * A change an agent proposed: exactly what will happen, field by field. Approve runs the stored change through
 * the same write functions as the rest of the hub; Dismiss changes nothing.
 */
export function ProposalCard({ action: initial, showRun = false }: { action: ActionView; showRun?: boolean }) {
  const router = useRouter();
  const [action, setAction] = useState(initial);
  const [lastInitial, setLastInitial] = useState(initial);
  const [busy, setBusy] = useState<"approve" | "dismiss" | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (initial !== lastInitial) {
    setLastInitial(initial);
    setAction(initial);
  }
  const { summary } = action;
  const pending = action.status === "pending";
  const headingId = `proposal-${action.id}`;

  const decide = async (what: "approve" | "dismiss") => {
    setBusy(what);
    setError(null);
    try {
      const res = await fetch(`/api/agents/actions/${action.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: what }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ActionView> & { error?: string };
      if (data && typeof data.status === "string") setAction(data as ActionView);
      else setError(data.error ?? "That didn't work. Please try again.");
      router.refresh();
    } catch {
      setError("Lost the connection. Check your network and try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      data-testid="proposal-card"
      data-action-id={action.id}
      data-status={action.status}
      className={`card relative overflow-hidden ${pending ? "border-brand-line shadow-[var(--shadow-panel),0_0_0_4px_var(--brand-wash)]" : ""}`}
    >
      {pending ? <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-hi to-transparent" /> : null}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h3 id={headingId} className="text-[0.875rem] font-semibold text-fg">
            {summary.title}
            {summary.target ? <span className="font-normal text-fg-2">: {summary.target}</span> : null}
          </h3>
          <p className="mt-0.5 text-[0.75rem] text-muted">
            Proposed by the {action.agentName} agent · {timeAgo(action.createdAt)}
            {showRun ? (
              <>
                {" · "}
                <Link href={`/agents/runs/${action.runId}`} className="underline decoration-line-bright underline-offset-2 hover:text-fg">
                  See the report
                </Link>
              </>
            ) : null}
          </p>
        </div>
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
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary btn-sm" disabled={busy !== null} onClick={() => decide("approve")}>
              <CheckIcon size={16} />
              {busy === "approve" ? "Approving…" : "Approve"}
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={busy !== null} onClick={() => decide("dismiss")}>
              {busy === "dismiss" ? "Dismissing…" : "Dismiss"}
            </button>
            {error ? (
              <p role="alert" className="text-[0.8125rem] text-bad">
                {error}
              </p>
            ) : null}
          </div>
        ) : (
          <Outcome action={action} />
        )}
      </div>
    </section>
  );
}
