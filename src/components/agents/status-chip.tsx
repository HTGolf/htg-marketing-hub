import type { RunStatus } from "@/lib/agents/state";

const TONE: Record<RunStatus, string> = {
  queued: "neutral",
  running: "brand",
  waiting: "neutral",
  done: "good",
  skipped: "neutral",
  failed: "bad",
  budget_reached: "warn",
};

/** A run's status as a chip; colour adds to the words, never replaces them. */
export function RunStatusChip({ status, label }: { status: RunStatus; label: string }) {
  return (
    <span className="chip" data-tone={TONE[status]} data-testid="run-status">
      {status === "running" ? <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" /> : null}
      {label}
    </span>
  );
}
