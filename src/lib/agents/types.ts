/** Shapes shared by the agents' server code, API routes and pages. Plain JSON only. */
import type { ChangeSummary } from "@/lib/assistant/types";
import type { AgentId } from "./registry";
import type { RunStatus } from "./state";

export interface Finding {
  title: string;
  detail: string;
  /** The data it came from: a tool and range, an item, a calendar entry. */
  source: string;
}

export interface Report {
  summary: string;
  findings: Finding[];
  /** Optional closing note on the proposed actions or what to do next. */
  next_steps?: string;
}

export interface RunRow {
  id: string;
  agent_id: AgentId;
  trigger: "manual" | "schedule";
  status: RunStatus;
  item_id: string | null;
  task: string;
  input_hash: string | null;
  input: unknown;
  step_count: number;
  tokens_used: number;
  cost_usd: number | string;
  report: Report | null;
  note: string | null;
  model: string | null;
  version: number;
  lease_until: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
}

export const RUN_COLUMNS =
  "id,agent_id,trigger,status,item_id,task,input_hash,input,step_count,tokens_used,cost_usd,report,note,model,version,lease_until,created_by,created_by_name,created_at,started_at,finished_at,updated_at";

export type StepRole = "task" | "assistant" | "tool_result" | "note";

export interface StepRow {
  id: string;
  seq: number;
  run_id: string;
  role: StepRole;
  content: unknown[] | null;
  tool_use_id: string | null;
  tool_name: string | null;
  tool_input: Record<string, unknown> | null;
  label: string | null;
  is_error: boolean;
  created_at: string;
}

export const STEP_COLUMNS = "id,seq,run_id,role,content,tool_use_id,tool_name,tool_input,label,is_error,created_at";

export type ActionStatus = "pending" | "approved" | "failed" | "dismissed";

export interface ActionRow {
  id: string;
  run_id: string;
  agent_id: AgentId;
  tool_name: string;
  tool_input: Record<string, unknown>;
  summary: ChangeSummary;
  status: ActionStatus;
  result: string | null;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  created_at: string;
}

export const ACTION_COLUMNS =
  "id,run_id,agent_id,tool_name,tool_input,summary,status,result,decided_by,decided_by_name,decided_at,created_at";

export interface SettingsRow {
  agent_id: string;
  enabled: boolean;
  schedule: "off" | "daily" | "weekly";
  weekday: number | null;
  monthly_budget_usd: number | string;
  schedule_set_at: string;
  updated_at: string;
}

/** One line of the step log, as the run page shows it. */
export interface LogLine {
  id: string;
  kind: "task" | "step" | "lookup" | "proposal" | "note" | "text";
  label: string;
  failed: boolean;
}

/** What the run page renders (and polls). */
export interface RunView {
  id: string;
  agentId: AgentId;
  agentName: string;
  trigger: "manual" | "schedule";
  status: RunStatus;
  statusLabel: string;
  task: string;
  itemId: string | null;
  itemTitle: string | null;
  steps: number;
  maxSteps: number;
  tokens: number;
  costUsd: number;
  note: string | null;
  report: Report | null;
  log: LogLine[];
  actions: ActionView[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  by: string | null;
}

export interface ActionView {
  id: string;
  runId: string;
  agentId: AgentId;
  agentName: string;
  toolName: string;
  summary: ChangeSummary;
  status: ActionStatus;
  result: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}
