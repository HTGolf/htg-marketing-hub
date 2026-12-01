/**
 * The run state machine. Pure, so it is unit tested.
 *
 * queued -> running -> (waiting <-> running)* -> done | failed | budget_reached
 * queued -> skipped (a scheduled run whose data has not changed since the last finished run)
 *
 * A run is advanced in bounded steps: each advance claims the run (a lease, plus a version number that every save
 * bumps), takes one step, saves, and releases it as "waiting" for the next advance. The browser advances runs it
 * is watching; the cron advances scheduled ones within its time budget; whoever opens a waiting run continues it.
 */

export const RUN_STATUSES = ["queued", "running", "waiting", "done", "skipped", "failed", "budget_reached"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const TERMINAL: ReadonlySet<RunStatus> = new Set(["done", "skipped", "failed", "budget_reached"]);
export const isTerminal = (s: RunStatus) => TERMINAL.has(s);

export type RunEvent = "claim" | "step" | "pause" | "finish" | "fail" | "budget" | "skip";

const NEXT: Record<RunStatus, Partial<Record<RunEvent, RunStatus>>> = {
  queued: { claim: "running", skip: "skipped", fail: "failed", budget: "budget_reached" },
  running: { step: "running", pause: "waiting", finish: "done", fail: "failed", budget: "budget_reached", claim: "running" },
  waiting: { claim: "running", fail: "failed", budget: "budget_reached" },
  done: {},
  skipped: {},
  failed: {},
  budget_reached: {},
};

/** The next status, or null when the event is not allowed (a finished run never changes again). */
export function transition(status: RunStatus, event: RunEvent): RunStatus | null {
  return NEXT[status]?.[event] ?? null;
}

/** How long a claim holds before another advance may take over (a crashed or abandoned step). */
export const LEASE_MS = 150_000;

export type ClaimDecision = { ok: true } | { ok: false; reason: "finished" | "busy" };

/** Whether an advance may claim this run now. A running run is busy while its lease holds. */
export function canClaim(run: { status: RunStatus; lease_until: string | null }, now: number = Date.now()): ClaimDecision {
  if (isTerminal(run.status)) return { ok: false, reason: "finished" };
  if (run.status === "running" && run.lease_until && Date.parse(run.lease_until) > now) return { ok: false, reason: "busy" };
  return { ok: true };
}

export const STATUS_LABEL: Record<RunStatus, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Waiting",
  done: "Done",
  skipped: "Skipped, no changes",
  failed: "Failed",
  budget_reached: "Budget reached",
};
