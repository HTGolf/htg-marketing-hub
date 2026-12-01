/**
 * Runs an agent job in bounded, resumable steps. Server only.
 *
 * One step = one model call (the assistant's tools, filtered to what the agent may use) plus its tool calls:
 * reads run straight away, changes are validated and saved as proposed actions (never executed), and the report
 * tool ends the run. State is saved after every step, so a run can stop at any point (a serverless time limit,
 * a closed tab) and the next advance carries on from the saved step log. Before each step the run checks its
 * hard limits, the agent's monthly budget and the overall spend cap.
 */
import Anthropic from "@anthropic-ai/sdk";
import { computeCostUsd } from "@/lib/ai/cost";
import { logAiError, mapAiError } from "@/lib/ai/errors";
import { MODELS } from "@/lib/ai/models";
import { AiApiError, AiConfigError, getClient, getSpendStatus, recordUsage } from "@/lib/ai/run";
import { SpendCapError } from "@/lib/ai/spend-cap";
import { buildApiMessages } from "@/lib/assistant/history";
import { todayLine } from "@/lib/assistant/prompt";
import { proposeWrite, runReadTool } from "@/lib/assistant/tools";
import type { StoredRow } from "@/lib/assistant/types";
import { activityLabel } from "@/lib/assistant/view";
import type { ServerSupabase } from "@/lib/supabase/server";
import { checkBudget, checkRunLimits } from "./budget";
import { notify } from "./notify";
import { AGENTS, unavailableReason, usageLabel, type AgentDefinition } from "./registry";
import { agentSpendThisMonth, getRun, insertAction, insertStep, loadSettings, loadSteps, runUsage, saveRun } from "./store";
import { LEASE_MS, canClaim, isTerminal, transition } from "./state";
import { LAST_STEP_NOTE, NUDGE_NOTE, REPORT_TOOL, agentToolDefinitions, buildAgentSystem, parseAgentCall, proposedResult } from "./tools";
import type { Report, RunRow, StepRow } from "./types";

const MAX_TOKENS_PER_STEP = 16000;

/** A failure with a message that is safe to show as is. */
class RunStop extends Error {
  constructor(
    message: string,
    readonly status: "failed" | "budget_reached",
  ) {
    super(message);
    this.name = "RunStop";
  }
}

const toolResult = (id: string, content: string, isError: boolean) => [
  { type: "tool_result", tool_use_id: id, content, ...(isError ? { is_error: true } : {}) },
];

const textOf = (content: unknown[] | null) =>
  (content ?? [])
    .filter((b): b is { type: "text"; text: string } => (b as { type?: string })?.type === "text")
    .map((b) => b.text)
    .join("\n\n")
    .trim();

/** The step log as Claude API messages: the task is the user's turn, everything after it is one tool loop. */
export function toApiMessages(steps: StepRow[], lastStep: boolean): Anthropic.MessageParam[] {
  const rows = steps
    .filter((s) => s.role !== "note")
    .map((s) => ({ ...s, role: s.role === "task" ? "user" : s.role, status: s.role === "tool_result" ? "auto" : null }) as unknown as StoredRow);
  const messages = buildApiMessages(rows, 10_000);
  const last = messages[messages.length - 1];
  const extra = lastStep ? LAST_STEP_NOTE : null;
  if (last?.role === "assistant") {
    // A run never resumes on the model's own turn (prefill is not allowed); ask for the report.
    messages.push({ role: "user", content: [{ type: "text", text: extra ?? NUDGE_NOTE }] });
  } else if (last && extra) {
    const content = typeof last.content === "string" ? [{ type: "text" as const, text: last.content }] : [...last.content];
    messages[messages.length - 1] = { role: "user", content: [...(content as Anthropic.ContentBlockParam[]), { type: "text", text: extra }] };
  }
  return messages;
}

async function brandVision(db: ServerSupabase): Promise<string> {
  const { data, error } = await db.from("brand_vision").select("content").maybeSingle();
  if (error || !data) throw new RunStop("The brand vision is missing. Add it on the Brand page.", "failed");
  return String(data.content);
}

async function callModel(agent: AgentDefinition, params: Anthropic.MessageStreamParams): Promise<Anthropic.Message> {
  const anthropic = getClient();
  try {
    return await anthropic.messages.stream(params).finalMessage();
  } catch (e) {
    const friendly = mapAiError(e);
    if (!friendly) throw e;
    logAiError(usageLabel(agent.id), friendly, (e as { status?: unknown }).status);
    throw new AiApiError(friendly);
  }
}

function fallbackReport(steps: StepRow[], extra: string | null): Report {
  const said = [...steps].reverse().find((s) => s.role === "assistant" && textOf(s.content));
  const summary = said ? textOf(said.content).slice(0, 2000) : "The agent stopped without writing a report.";
  return { summary, findings: [], ...(extra ? { next_steps: extra } : {}) };
}

interface StepOutcome {
  run: RunRow;
  end: boolean;
}

async function finish(db: ServerSupabase, run: RunRow, patch: Partial<RunRow>): Promise<RunRow> {
  const saved = await saveRun(db, run, { ...patch, lease_until: null, finished_at: new Date().toISOString() });
  if (!saved) throw new Error("The run was changed by someone else.");
  return saved;
}

/** One model call and its tool calls. Saves everything before returning. */
async function takeStep(db: ServerSupabase, agent: AgentDefinition, run: RunRow): Promise<StepOutcome> {
  const limits = checkRunLimits(run.step_count, run.tokens_used);
  const steps = await loadSteps(db, run.id);
  if (!limits.ok) {
    await insertStep(db, run.id, { role: "note", label: limits.message, is_error: true });
    return { run: await finish(db, run, { status: "done", report: run.report ?? fallbackReport(steps, limits.message), note: limits.message }), end: true };
  }

  // Budget first: no step starts unless its likely cost fits the agent's budget and the overall cap.
  const [spend, cap, settings] = await Promise.all([agentSpendThisMonth(db), getSpendStatus(db), loadSettings(db, agent.id)]);
  const budget = checkBudget({
    agentSpentUsd: spend[agent.id],
    agentBudgetUsd: settings.budgetUsd,
    totalSpentUsd: cap.spentUsd,
    capUsd: cap.capUsd,
    runCostUsd: Number(run.cost_usd) || 0,
    runSteps: run.step_count,
    model: agent.model,
  });
  if (!budget.ok) throw new RunStop(budget.message, "budget_reached");

  const cfg = MODELS[agent.model];
  const system = buildAgentSystem(agent, await brandVision(db));
  const message = await callModel(agent, {
    model: cfg.id,
    max_tokens: MAX_TOKENS_PER_STEP,
    output_config: { effort: cfg.effort },
    system: [
      { type: "text", text: system, cache_control: { type: "ephemeral" } },
      { type: "text", text: todayLine(new Date(run.created_at)) },
    ],
    tools: agentToolDefinitions(agent),
    tool_choice: { type: "auto" },
    cache_control: { type: "ephemeral" },
    messages: toApiMessages(steps, limits.last),
  });
  await recordUsage(db, { itemId: run.item_id, agent: usageLabel(agent.id), model: agent.model, usage: message.usage, runId: run.id });
  const u = message.usage;
  const tokens = {
    inputTokens: u?.input_tokens ?? 0,
    outputTokens: u?.output_tokens ?? 0,
    cacheReadTokens: u?.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u?.cache_creation_input_tokens ?? 0,
  };
  const counted = {
    step_count: run.step_count + 1,
    tokens_used: run.tokens_used + tokens.inputTokens + tokens.outputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens,
    cost_usd: Math.round(((Number(run.cost_usd) || 0) + computeCostUsd(tokens, cfg.pricing)) * 1e6) / 1e6,
  };
  const stepNo = counted.step_count;

  const uses = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  if (message.stop_reason === "refusal" || (message.stop_reason === "max_tokens" && uses.length > 0)) {
    const kept = message.content.filter((b) => b.type === "text");
    if (kept.length) await insertStep(db, run.id, { role: "assistant", content: kept, label: `Step ${stepNo}` });
    const why = message.stop_reason === "refusal" ? "Claude declined this job. Try rewording the question." : "The step was cut off before it finished.";
    await insertStep(db, run.id, { role: "note", label: why, is_error: true });
    return { run: await finish(db, run, { ...counted, status: "failed", note: why }), end: true };
  }

  await insertStep(db, run.id, { role: "assistant", content: message.content, label: `Step ${stepNo}` });

  let report: Report | null = null;
  for (const use of uses) {
    const parsed = parseAgentCall(agent, use.name, use.input);
    if (!parsed.ok) {
      await insertStep(db, run.id, {
        role: "tool_result",
        tool_use_id: use.id,
        tool_name: use.name,
        content: toolResult(use.id, parsed.error, true),
        label: use.name === REPORT_TOOL ? "The report needed fixing" : `Couldn't use ${use.name}`,
        is_error: true,
      });
      continue;
    }
    if (parsed.kind === "report") {
      report = parsed.report;
      await insertStep(db, run.id, { role: "tool_result", tool_use_id: use.id, tool_name: use.name, content: toolResult(use.id, "Report saved.", false), label: "Saved the report" });
      continue;
    }
    if (parsed.kind === "read") {
      let outcome;
      try {
        outcome = await runReadTool(db, parsed.name, parsed.input);
      } catch (e) {
        outcome = { content: `The lookup failed: ${e instanceof Error ? e.message : "unknown error"}`, isError: true };
      }
      await insertStep(db, run.id, {
        role: "tool_result",
        tool_use_id: use.id,
        tool_name: use.name,
        tool_input: parsed.input,
        content: toolResult(use.id, outcome.content, outcome.isError),
        label: activityLabel(parsed.name, parsed.input),
        is_error: outcome.isError,
      });
      continue;
    }
    // A change: validated, summarised exactly as the approval card will show it, saved, never run.
    const proposal = await proposeWrite(db, parsed.name, parsed.input);
    if (!proposal.ok) {
      await insertStep(db, run.id, {
        role: "tool_result",
        tool_use_id: use.id,
        tool_name: use.name,
        tool_input: parsed.input,
        content: toolResult(use.id, proposal.outcome.content, true),
        label: "Couldn't prepare a proposed change",
        is_error: true,
      });
      continue;
    }
    const title = `${proposal.summary.title}${proposal.summary.target ? `: ${proposal.summary.target}` : ""}`;
    const action = await insertAction(db, { run_id: run.id, agent_id: agent.id, tool_name: parsed.name, tool_input: parsed.input, summary: proposal.summary });
    await insertStep(db, run.id, {
      role: "tool_result",
      tool_use_id: use.id,
      tool_name: use.name,
      tool_input: parsed.input,
      content: toolResult(use.id, proposedResult(title), false),
      label: `Proposed: ${title}`,
    });
    await notify({ type: "approval_needed", runId: run.id, agentId: agent.id, actionId: action.id, title });
  }

  if (report) {
    const saved = await finish(db, run, { ...counted, status: "done", report });
    await notify({ type: "run_finished", runId: run.id, agentId: agent.id, status: "done", summary: report.summary });
    return { run: saved, end: true };
  }

  const answeredInWords = uses.length === 0;
  const nudged = steps.filter((s) => s.role === "task").length > 1;
  if ((answeredInWords && (nudged || limits.last)) || (!answeredInWords && limits.last)) {
    // Out of steps (or asked twice): keep what it said as the report rather than spend more.
    const why = limits.last ? "Reached the step limit before the agent saved a report; its last words are kept." : null;
    const all = await loadSteps(db, run.id);
    if (why) await insertStep(db, run.id, { role: "note", label: why });
    const saved = await finish(db, run, { ...counted, status: "done", report: fallbackReport(all, why), note: why });
    await notify({ type: "run_finished", runId: run.id, agentId: agent.id, status: "done", summary: saved.report?.summary ?? null });
    return { run: saved, end: true };
  }
  if (answeredInWords) {
    await insertStep(db, run.id, { role: "task", content: [{ type: "text", text: NUDGE_NOTE }], label: "Asked the agent to save its report" });
  }
  const saved = await saveRun(db, run, { ...counted, status: "running", lease_until: new Date(Date.now() + LEASE_MS).toISOString() });
  if (!saved) throw new Error("The run was changed by someone else.");
  return { run: saved, end: false };
}

export interface AdvanceOptions {
  /** Stop starting new steps after this time (ms since epoch). */
  deadline: number;
  /** At most this many steps in this call (the browser takes one per request so the log updates). */
  maxSteps?: number;
}

export type AdvanceResult = { run: RunRow | null; busy: boolean };

/**
 * Claims the run, takes steps until it finishes, the deadline passes or maxSteps is reached, and releases it as
 * "waiting" if it is not finished. Another advance holding the lease leaves it alone (busy).
 */
export async function advanceRun(db: ServerSupabase, runId: string, opts: AdvanceOptions): Promise<AdvanceResult> {
  let run = await getRun(db, runId);
  if (!run) return { run: null, busy: false };
  const claim = canClaim(run);
  if (!claim.ok) return { run, busy: claim.reason === "busy" };
  const agent = AGENTS[run.agent_id];

  const unavailable = unavailableReason(agent);
  if (unavailable) {
    return { run: await finish(db, run, { status: "failed", note: `${agent.name} can't run yet: ${unavailable}.` }), busy: false };
  }
  if (!transition(run.status, "claim")) return { run, busy: false };
  const claimed = await saveRun(db, run, {
    status: "running",
    lease_until: new Date(Date.now() + LEASE_MS).toISOString(),
    started_at: run.started_at ?? new Date().toISOString(),
  });
  if (!claimed) return { run: await getRun(db, runId), busy: true };
  run = claimed;

  let taken = 0;
  try {
    for (;;) {
      if (Date.now() >= opts.deadline || taken >= (opts.maxSteps ?? Infinity)) {
        const paused = await saveRun(db, run, { status: "waiting", lease_until: null });
        return { run: paused ?? run, busy: false };
      }
      const out = await takeStep(db, agent, run);
      taken += 1;
      run = out.run;
      if (out.end || isTerminal(run.status)) return { run, busy: false };
    }
  } catch (e) {
    const latest = (await getRun(db, runId)) ?? run;
    let status: "failed" | "budget_reached" = "failed";
    let message = "The run stopped because of an unexpected error.";
    if (e instanceof RunStop) {
      status = e.status;
      message = e.message;
    } else if (e instanceof SpendCapError) {
      status = "budget_reached";
      message = e.message;
    } else if (e instanceof AiApiError || e instanceof AiConfigError) {
      message = e.message;
    } else {
      console.error("[agents] run failed", e instanceof Error ? e.name : typeof e);
    }
    await insertStep(db, runId, { role: "note", label: message, is_error: true }).catch(() => null);
    // ai_usage is the record of what was spent, including a call whose step could not be saved.
    const measured = await runUsage(db, runId).catch(() => null);
    const usage = measured ? { tokens_used: measured.tokens, cost_usd: measured.costUsd } : {};
    const done = await saveRun(db, latest, { ...usage, status, note: message.slice(0, 1000), lease_until: null, finished_at: new Date().toISOString() });
    if (status === "budget_reached") await notify({ type: "budget_reached", runId, agentId: agent.id, message });
    else await notify({ type: "run_finished", runId, agentId: agent.id, status: "failed", summary: message });
    return { run: done ?? latest, busy: false };
  }
}
