/** Stored rows -> what the agent pages show. Pure. */
import { activityLabel } from "@/lib/assistant/view";
import { MAX_STEPS } from "./budget";
import { AGENTS } from "./registry";
import { STATUS_LABEL } from "./state";
import { REPORT_TOOL } from "./tools";
import type { ActionRow, ActionView, LogLine, RunRow, RunView, StepRow } from "./types";

type TextBlock = { type: "text"; text: string };
const isText = (b: unknown): b is TextBlock =>
  typeof b === "object" && b !== null && (b as { type?: unknown }).type === "text" && typeof (b as { text?: unknown }).text === "string";

const clip = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** The step log in plain language: what the agent looked at, what it proposed, where it stopped. */
export function toLogLines(steps: StepRow[]): LogLine[] {
  const out: LogLine[] = [];
  let step = 0;
  for (const s of steps) {
    if (s.role === "task") {
      // The opening task is shown on the page itself; later task rows are reminders from the app.
      if (step > 0) out.push({ id: s.id, kind: "note", label: s.label ?? "Asked the agent to finish its report", failed: false });
      continue;
    }
    if (s.role === "assistant") {
      step += 1;
      const said = (s.content ?? []).filter(isText).map((b) => b.text).join(" ");
      out.push({ id: s.id, kind: "step", label: s.label ?? `Step ${step}`, failed: false });
      if (said.trim()) out.push({ id: `${s.id}-text`, kind: "text", label: clip(said, 280), failed: false });
      continue;
    }
    if (s.role === "note") {
      out.push({ id: s.id, kind: "note", label: s.label ?? "", failed: s.is_error });
      continue;
    }
    // tool_result
    if (s.tool_name === REPORT_TOOL) {
      out.push({ id: s.id, kind: "note", label: s.is_error ? "The report needed fixing" : "Saved the report", failed: s.is_error });
    } else if (s.label?.startsWith("Proposed")) {
      out.push({ id: s.id, kind: "proposal", label: s.label, failed: s.is_error });
    } else {
      out.push({ id: s.id, kind: "lookup", label: s.label ?? activityLabel(s.tool_name, s.tool_input), failed: s.is_error });
    }
  }
  return out;
}

export function toActionView(a: ActionRow): ActionView {
  return {
    id: a.id,
    runId: a.run_id,
    agentId: a.agent_id,
    agentName: AGENTS[a.agent_id]?.name ?? a.agent_id,
    toolName: a.tool_name,
    summary: a.summary,
    status: a.status,
    result: a.result,
    decidedBy: a.decided_by_name,
    decidedAt: a.decided_at,
    createdAt: a.created_at,
  };
}

export function toRunView(run: RunRow, steps: StepRow[], actions: ActionRow[], itemTitle: string | null, userId: string | null): RunView {
  const agent = AGENTS[run.agent_id];
  return {
    id: run.id,
    agentId: run.agent_id,
    agentName: agent?.name ?? run.agent_id,
    trigger: run.trigger,
    status: run.status,
    statusLabel: STATUS_LABEL[run.status] ?? run.status,
    task: run.task,
    itemId: run.item_id,
    itemTitle,
    steps: run.step_count,
    maxSteps: MAX_STEPS,
    tokens: run.tokens_used,
    costUsd: Number(run.cost_usd) || 0,
    note: run.note,
    report: run.report,
    log: toLogLines(steps),
    actions: [...actions].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(toActionView),
    createdAt: run.created_at,
    startedAt: run.started_at,
    finishedAt: run.finished_at,
    by: run.trigger === "schedule" ? "Schedule" : userId && run.created_by === userId ? "you" : (run.created_by_name ?? null),
  };
}

/** "1m 20s", "45s", "—". */
export function formatDuration(startedAt: string | null, finishedAt: string | null): string {
  if (!startedAt || !finishedAt) return "—";
  const ms = Date.parse(finishedAt) - Date.parse(startedAt);
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

/** Run costs are often under a cent: "$0.42", "under $0.01", "$0.00". */
export function formatCost(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0.00";
  if (usd < 0.01) return "under $0.01";
  return `$${usd.toFixed(2)}`;
}
