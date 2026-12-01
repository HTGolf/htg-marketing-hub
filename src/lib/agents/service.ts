/**
 * Starting runs: on demand (a person handing a job to an agent) and on schedule (the daily cron). Server only.
 */
import { MODELS } from "@/lib/ai/models";
import { getSpendStatus } from "@/lib/ai/run";
import { hashInput } from "@/lib/suggestions/hash";
import type { ServerSupabase } from "@/lib/supabase/server";
import { checkBudget } from "./budget";
import { skipReason } from "./cron";
import { AGENT_LIST, AGENTS, unavailableReason, type AgentId } from "./registry";
import { advanceRun } from "./runner";
import { isDue, teamDate } from "./schedule";
import { earlyReport, itemData, scheduledInput, seoAuditData } from "./scopes";
import { agentSpendThisMonth, insertRun, insertStep, lastScheduledRuns, listRuns, loadAllSettings, loadSettings } from "./store";
import { canClaim, isTerminal } from "./state";
import { buildTaskMessage } from "./tools";
import type { RunRow } from "./types";

export type StartResult = { ok: true; run: RunRow } | { ok: false; status: number; error: string; code?: string };

/** Starts an on-demand run. Nothing calls the model here; the browser advances it step by step. */
export async function startManualRun(
  db: ServerSupabase,
  user: { id: string; name: string | null },
  args: { agentId: AgentId; task: string; itemId?: string | null },
): Promise<StartResult> {
  const agent = AGENTS[args.agentId];
  const unavailable = unavailableReason(agent);
  if (unavailable) return { ok: false, status: 409, error: `${agent.name} can't run yet: ${unavailable}.` };
  const settings = await loadSettings(db, agent.id);
  if (!settings.enabled) return { ok: false, status: 409, error: `${agent.name} is turned off. Turn it on from its page first.` };

  // Refuse up front when the first step could not run anyway.
  const [spend, cap] = await Promise.all([agentSpendThisMonth(db), getSpendStatus(db)]);
  const budget = checkBudget({
    agentSpentUsd: spend[agent.id],
    agentBudgetUsd: settings.budgetUsd,
    totalSpentUsd: cap.spentUsd,
    capUsd: cap.capUsd,
    runCostUsd: 0,
    runSteps: 0,
    model: agent.model,
  });
  if (!budget.ok) return { ok: false, status: 402, error: budget.message, code: "budget" };

  let data: Record<string, unknown> | null = null;
  if (args.itemId) {
    const item = await itemData(db, args.itemId);
    if (!item) return { ok: false, status: 404, error: "That item no longer exists." };
    data = item.data;
  }
  if (agent.id === "seo") {
    // Works from the latest finished audit. Without one the run ends here with a plain report and no model call.
    const audit = await seoAuditData(db);
    if ("note" in audit) {
      const run = await insertRun(db, {
        agent_id: agent.id,
        trigger: "manual",
        status: "done",
        item_id: args.itemId ?? null,
        task: args.task,
        input: data,
        report: earlyReport(audit.note),
        model: MODELS[agent.model].id,
        created_by: user.id,
        created_by_name: user.name,
        finished_at: new Date().toISOString(),
      });
      return { ok: true, run };
    }
    data = { ...(data ?? {}), ...audit.data };
  }
  const run = await insertRun(db, {
    agent_id: agent.id,
    trigger: "manual",
    item_id: args.itemId ?? null,
    task: args.task,
    input: data,
    model: MODELS[agent.model].id,
    created_by: user.id,
    created_by_name: user.name,
  });
  await insertStep(db, run.id, { role: "task", content: [{ type: "text", text: buildTaskMessage(args.task, data, `Today is ${teamDate(new Date())}.`) }], label: "Task" });
  return { ok: true, run };
}

export interface CronOutcome {
  agentId: AgentId;
  result: "not_due" | "unavailable" | "in_progress" | "skipped" | "started";
  runId?: string;
  note?: string;
}

/**
 * The daily tick: start every due agent (or record a skip when its data has not changed, with no model call),
 * then advance scheduled runs until the time budget is used. Unfinished runs carry on at the next tick or when
 * someone opens them.
 */
export async function runCron(db: ServerSupabase, opts: { now?: Date; deadline: number }): Promise<{ outcomes: CronOutcome[]; advanced: { runId: string; status: string }[] }> {
  const now = opts.now ?? new Date();
  const settings = await loadAllSettings(db);
  const outcomes: CronOutcome[] = [];

  for (const agent of AGENT_LIST) {
    const s = settings[agent.id];
    if (unavailableReason(agent)) {
      outcomes.push({ agentId: agent.id, result: "unavailable" });
      continue;
    }
    const { last, lastDone } = await lastScheduledRuns(db, agent.id);
    if (last && !isTerminal(last.status)) {
      // The previous scheduled run is still going: finish it (below) before starting another.
      outcomes.push({ agentId: agent.id, result: "in_progress", runId: last.id });
      continue;
    }
    if (!isDue({ schedule: s.schedule, enabled: s.enabled, scheduleSetAt: s.scheduleSetAt, lastScheduledAt: last?.created_at ?? null, now })) {
      outcomes.push({ agentId: agent.id, result: "not_due" });
      continue;
    }
    const input = await scheduledInput(db, agent.id, now);
    if (!input) {
      outcomes.push({ agentId: agent.id, result: "unavailable" });
      continue;
    }
    const hash = hashInput({ agent: agent.id, task: input.task, data: input.data });
    const skipNote = skipReason(input, hash, lastDone);
    const base = { agent_id: agent.id, trigger: "schedule" as const, task: input.task, input_hash: hash, input: input.data, model: MODELS[agent.model].id };
    if (skipNote) {
      const run = await insertRun(db, { ...base, status: "skipped", note: skipNote, finished_at: now.toISOString() });
      outcomes.push({ agentId: agent.id, result: "skipped", runId: run.id, note: skipNote });
      continue;
    }
    const run = await insertRun(db, base);
    await insertStep(db, run.id, { role: "task", content: [{ type: "text", text: buildTaskMessage(input.task, input.data, `Today is ${teamDate(now)}.`) }], label: "Task" });
    outcomes.push({ agentId: agent.id, result: "started", runId: run.id });
  }

  // Advance scheduled runs that are not finished, oldest first, within the time budget.
  const open = (await listRuns(db, { limit: 50 })).filter((r) => r.trigger === "schedule" && !isTerminal(r.status) && canClaim(r).ok).reverse();
  const advanced: { runId: string; status: string }[] = [];
  for (const run of open) {
    if (Date.now() >= opts.deadline) break;
    const out = await advanceRun(db, run.id, { deadline: opts.deadline });
    advanced.push({ runId: run.id, status: out.run?.status ?? "missing" });
  }
  return { outcomes, advanced };
}
