/**
 * Per-agent monthly budgets inside the overall spend cap, and the per-run hard limits. Pure, so it is unit tested.
 * Checked before every step: a step only starts when its likely cost fits both the agent's budget and the cap.
 */
import type { ModelKey } from "@/lib/ai/models";

/** Per-run hard limits. */
export const MAX_STEPS = 8;
export const MAX_RUN_TOKENS = 400_000;

/** What a step is assumed to cost before any step of the run has been measured (USD). */
export const MIN_STEP_ESTIMATE_USD: Record<ModelKey, number> = { haiku: 0.003, sonnet: 0.03, opus: 0.06 };

export const DEFAULT_MONTHLY_BUDGET_USD = 5;

export interface BudgetInput {
  /** This agent's spend this month (UTC month, like the spend cap), including this run so far. */
  agentSpentUsd: number;
  agentBudgetUsd: number;
  /** All AI spend this month and the cap from Settings. */
  totalSpentUsd: number;
  capUsd: number;
  /** This run so far. */
  runCostUsd: number;
  runSteps: number;
  model: ModelKey;
}

export type BudgetCheck = { ok: true; estimateUsd: number } | { ok: false; reason: "agent" | "cap"; message: string };

/** The likely cost of the next step: the run's average so far, never below the model's floor. */
export function nextStepEstimate(runCostUsd: number, runSteps: number, model: ModelKey): number {
  const floor = MIN_STEP_ESTIMATE_USD[model];
  if (runSteps <= 0) return floor;
  return Math.max(floor, runCostUsd / runSteps);
}

const usd = (n: number) => `$${n.toFixed(2)}`;

export function checkBudget(input: BudgetInput): BudgetCheck {
  const estimateUsd = nextStepEstimate(input.runCostUsd, input.runSteps, input.model);
  if (input.totalSpentUsd >= input.capUsd || input.totalSpentUsd + estimateUsd > input.capUsd) {
    return {
      ok: false,
      reason: "cap",
      message: `The monthly AI spend cap would be exceeded (${usd(input.totalSpentUsd)} of ${usd(input.capUsd)} used). Raise it in Settings.`,
    };
  }
  if (input.agentSpentUsd >= input.agentBudgetUsd || input.agentSpentUsd + estimateUsd > input.agentBudgetUsd) {
    return {
      ok: false,
      reason: "agent",
      message: `This agent's monthly budget would be exceeded (${usd(input.agentSpentUsd)} of ${usd(input.agentBudgetUsd)} used). Raise it on the agent's page.`,
    };
  }
  return { ok: true, estimateUsd };
}

export type LimitCheck = { ok: true; last: boolean } | { ok: false; message: string };

/**
 * The per-run hard limits. `last` means this is the final step the run may take: the agent is told to write its
 * report now. Past the limits no further model call is made.
 */
export function checkRunLimits(steps: number, tokens: number, maxSteps = MAX_STEPS, maxTokens = MAX_RUN_TOKENS): LimitCheck {
  if (steps >= maxSteps) return { ok: false, message: `Stopped at the limit of ${maxSteps} steps.` };
  if (tokens >= maxTokens) return { ok: false, message: `Stopped at the limit of ${maxTokens.toLocaleString("en-US")} tokens.` };
  return { ok: true, last: steps + 1 >= maxSteps || tokens >= maxTokens * 0.75 };
}
