/**
 * Database access for agents: settings, runs, the step log and proposed actions. Team-wide tables (migration
 * 0007); every function takes the client it should use, so the cron (service role) and pages (the signed-in
 * user) share them.
 */
import { monthStartIso } from "@/lib/ai/spend-cap";
import type { ServerSupabase } from "@/lib/supabase/server";
import { DEFAULT_MONTHLY_BUDGET_USD } from "./budget";
import { AGENTS, AGENT_IDS, isAgentId, usageLabel, type AgentDefinition, type AgentId } from "./registry";
import { scheduleFromRow, type Schedule } from "./schedule";
import type { RunStatus } from "./state";
import {
  ACTION_COLUMNS,
  RUN_COLUMNS,
  STEP_COLUMNS,
  type ActionRow,
  type Report,
  type RunRow,
  type SettingsRow,
  type StepRole,
  type StepRow,
} from "./types";

export const AGENTS_SETUP_MESSAGE = "Agents aren't set up yet. Run migration 0007 in Supabase.";

export function isMissingAgentsTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "PGRST205" || error.code === "42P01") return true;
  return /agent_(settings|runs|run_steps|actions)/.test(error.message ?? "") && /does not exist|could not find/i.test(error.message ?? "");
}

export class AgentsMissingError extends Error {
  constructor() {
    super(AGENTS_SETUP_MESSAGE);
    this.name = "AgentsMissingError";
  }
}

function check<T>(res: { data: T | null; error: { code?: string; message?: string } | null }, what: string): T {
  if (res.error) {
    if (isMissingAgentsTable(res.error)) throw new AgentsMissingError();
    throw new Error(`Could not ${what}: ${res.error.message ?? "unknown error"}`);
  }
  return res.data as T;
}

// ---------------------------------------------------------------- settings

export interface EffectiveSettings {
  agentId: AgentId;
  enabled: boolean;
  schedule: Schedule;
  budgetUsd: number;
  scheduleSetAt: string | null;
  saved: boolean;
}

/** The row, or the agent's defaults when nothing was saved yet. */
export function effectiveSettings(agent: AgentDefinition, row: SettingsRow | null | undefined): EffectiveSettings {
  if (!row) {
    return {
      agentId: agent.id,
      enabled: true,
      schedule: agent.defaultSchedule,
      budgetUsd: agent.defaultBudgetUsd ?? DEFAULT_MONTHLY_BUDGET_USD,
      scheduleSetAt: null,
      saved: false,
    };
  }
  return {
    agentId: agent.id,
    enabled: Boolean(row.enabled),
    schedule: scheduleFromRow(row) ?? { kind: "off" },
    budgetUsd: Number(row.monthly_budget_usd),
    scheduleSetAt: row.schedule_set_at ?? null,
    saved: true,
  };
}

export async function loadAllSettings(db: ServerSupabase): Promise<Record<AgentId, EffectiveSettings>> {
  const rows = check(await db.from("agent_settings").select("*"), "read agent settings") as SettingsRow[];
  const byId = new Map(rows.map((r) => [r.agent_id, r]));
  return Object.fromEntries(AGENT_IDS.map((id) => [id, effectiveSettings(AGENTS[id], byId.get(id))])) as Record<AgentId, EffectiveSettings>;
}

export async function loadSettings(db: ServerSupabase, agentId: AgentId): Promise<EffectiveSettings> {
  const row = check(await db.from("agent_settings").select("*").eq("agent_id", agentId).maybeSingle(), "read agent settings") as SettingsRow | null;
  return effectiveSettings(AGENTS[agentId], row);
}

// ---------------------------------------------------------------- spend

/** Each agent's spend this month (UTC month, like the spend cap), from ai_usage rows labelled agent:<id>. */
export async function agentSpendThisMonth(db: ServerSupabase, now = new Date()): Promise<Record<AgentId, number>> {
  const { data, error } = await db.from("ai_usage").select("agent,cost_usd").gte("created_at", monthStartIso(now));
  if (error) throw new Error(`Could not read AI usage: ${error.message}`);
  const out = Object.fromEntries(AGENT_IDS.map((id) => [id, 0])) as Record<AgentId, number>;
  for (const row of data ?? []) {
    const label = String(row.agent ?? "");
    for (const id of AGENT_IDS) if (label === usageLabel(id)) out[id] += Number(row.cost_usd) || 0;
  }
  return out;
}

/** One run's model cost and tokens, from ai_usage. */
export async function runUsage(db: ServerSupabase, runId: string): Promise<{ costUsd: number; tokens: number }> {
  const { data, error } = await db
    .from("ai_usage")
    .select("cost_usd,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens")
    .eq("run_id", runId);
  if (error) throw new Error(`Could not read AI usage: ${error.message}`);
  let costUsd = 0;
  let tokens = 0;
  for (const r of data ?? []) {
    costUsd += Number(r.cost_usd) || 0;
    tokens += (Number(r.input_tokens) || 0) + (Number(r.output_tokens) || 0) + (Number(r.cache_read_tokens) || 0) + (Number(r.cache_write_tokens) || 0);
  }
  return { costUsd: Math.round(costUsd * 1e6) / 1e6, tokens };
}

// ---------------------------------------------------------------- runs

export async function getRun(db: ServerSupabase, id: string): Promise<RunRow | null> {
  const row = check(await db.from("agent_runs").select(RUN_COLUMNS).eq("id", id).maybeSingle(), "read the run") as RunRow | null;
  return row && isAgentId(row.agent_id) ? row : null;
}

export async function listRuns(db: ServerSupabase, opts: { agentId?: AgentId; limit?: number; status?: RunStatus } = {}): Promise<RunRow[]> {
  let q = db.from("agent_runs").select(RUN_COLUMNS).order("created_at", { ascending: false });
  if (opts.agentId) q = q.eq("agent_id", opts.agentId);
  if (opts.status) q = q.eq("status", opts.status);
  const rows = check(await q.limit(opts.limit ?? 30), "read runs") as RunRow[];
  return rows.filter((r) => isAgentId(r.agent_id));
}

/** The last scheduled run of an agent (any outcome) and the last finished one, for due and skip checks. */
export async function lastScheduledRuns(db: ServerSupabase, agentId: AgentId): Promise<{ last: RunRow | null; lastDone: RunRow | null }> {
  const rows = check(
    await db.from("agent_runs").select(RUN_COLUMNS).eq("agent_id", agentId).eq("trigger", "schedule").order("created_at", { ascending: false }).limit(20),
    "read runs",
  ) as RunRow[];
  return { last: rows[0] ?? null, lastDone: rows.find((r) => r.status === "done") ?? null };
}

export interface NewRun {
  agent_id: AgentId;
  trigger: "manual" | "schedule";
  status?: RunStatus;
  item_id?: string | null;
  task: string;
  input_hash?: string | null;
  input?: unknown;
  note?: string | null;
  report?: Report | null;
  model?: string | null;
  created_by?: string | null;
  created_by_name?: string | null;
  finished_at?: string | null;
}

export async function insertRun(db: ServerSupabase, run: NewRun): Promise<RunRow> {
  return check(await db.from("agent_runs").insert(run).select(RUN_COLUMNS).single(), "start the run") as RunRow;
}

/** Updates a run only if nobody else saved it since `version` (returns null when someone did). */
export async function saveRun(db: ServerSupabase, run: Pick<RunRow, "id" | "version">, patch: Partial<RunRow>): Promise<RunRow | null> {
  const { data, error } = await db
    .from("agent_runs")
    .update({ ...patch, version: run.version + 1, updated_at: new Date().toISOString() })
    .eq("id", run.id)
    .eq("version", run.version)
    .select(RUN_COLUMNS);
  if (error) throw new Error(`Could not save the run: ${error.message}`);
  return ((data ?? [])[0] as RunRow | undefined) ?? null;
}

// ---------------------------------------------------------------- steps

export async function loadSteps(db: ServerSupabase, runId: string): Promise<StepRow[]> {
  return check(await db.from("agent_run_steps").select(STEP_COLUMNS).eq("run_id", runId).order("seq", { ascending: true }), "read the step log") as StepRow[];
}

export interface NewStep {
  role: StepRole;
  content?: unknown[] | null;
  tool_use_id?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  label?: string | null;
  is_error?: boolean;
}

export async function insertStep(db: ServerSupabase, runId: string, step: NewStep): Promise<StepRow> {
  const label = step.label ? (step.label.length > 300 ? `${step.label.slice(0, 299)}…` : step.label) : null;
  return check(
    await db.from("agent_run_steps").insert({ run_id: runId, ...step, label }).select(STEP_COLUMNS).single(),
    "save the step",
  ) as StepRow;
}

// ---------------------------------------------------------------- actions

export async function listActions(db: ServerSupabase, opts: { runId?: string; status?: ActionRow["status"]; limit?: number } = {}): Promise<ActionRow[]> {
  let q = db.from("agent_actions").select(ACTION_COLUMNS).order("created_at", { ascending: false });
  if (opts.runId) q = q.eq("run_id", opts.runId);
  if (opts.status) q = q.eq("status", opts.status);
  const rows = check(await q.limit(opts.limit ?? 50), "read proposed changes") as ActionRow[];
  return rows.filter((r) => isAgentId(r.agent_id));
}

export async function getAction(db: ServerSupabase, id: string): Promise<ActionRow | null> {
  return check(await db.from("agent_actions").select(ACTION_COLUMNS).eq("id", id).maybeSingle(), "read the proposed change") as ActionRow | null;
}

export async function insertAction(db: ServerSupabase, action: Omit<ActionRow, "id" | "status" | "result" | "decided_by" | "decided_by_name" | "decided_at" | "created_at">): Promise<ActionRow> {
  return check(await db.from("agent_actions").insert(action).select(ACTION_COLUMNS).single(), "save the proposed change") as ActionRow;
}

export async function itemTitles(db: ServerSupabase, ids: (string | null)[]): Promise<Record<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!wanted.length) return {};
  const { data } = await db.from("marketing_items").select("id,title").in("id", wanted);
  return Object.fromEntries((data ?? []).map((r) => [String(r.id), String(r.title)]));
}
