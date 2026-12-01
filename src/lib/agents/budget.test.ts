import { describe, expect, it } from "vitest";
import { MAX_STEPS, MIN_STEP_ESTIMATE_USD, checkBudget, checkRunLimits, nextStepEstimate } from "./budget";

const base = { agentSpentUsd: 1, agentBudgetUsd: 5, totalSpentUsd: 20, capUsd: 200, runCostUsd: 0, runSteps: 0, model: "sonnet" as const };

describe("budgets", () => {
  it("allows a step that fits both the agent's budget and the cap", () => {
    expect(checkBudget(base)).toEqual({ ok: true, estimateUsd: MIN_STEP_ESTIMATE_USD.sonnet });
  });

  it("estimates the next step from the run's average, never below the floor", () => {
    expect(nextStepEstimate(0, 0, "haiku")).toBe(MIN_STEP_ESTIMATE_USD.haiku);
    expect(nextStepEstimate(0.3, 3, "sonnet")).toBeCloseTo(0.1);
    expect(nextStepEstimate(0.001, 2, "sonnet")).toBe(MIN_STEP_ESTIMATE_USD.sonnet);
  });

  it("stops when the agent's budget is reached or the next step would pass it", () => {
    const reached = checkBudget({ ...base, agentSpentUsd: 5 });
    expect(reached.ok).toBe(false);
    expect(!reached.ok && reached.reason).toBe("agent");
    const wouldPass = checkBudget({ ...base, agentSpentUsd: 4.9, runCostUsd: 0.6, runSteps: 3 });
    expect(!wouldPass.ok && wouldPass.reason).toBe("agent");
    expect(checkBudget({ ...base, agentSpentUsd: 0, agentBudgetUsd: 0 }).ok).toBe(false);
  });

  it("the overall cap wins over the agent's budget", () => {
    const capped = checkBudget({ ...base, agentSpentUsd: 9, totalSpentUsd: 199.99 });
    expect(!capped.ok && capped.reason).toBe("cap");
    expect(!capped.ok && capped.message).toMatch(/spend cap/);
  });

  it("per-run hard limits: steps and tokens, with the last step flagged", () => {
    expect(checkRunLimits(0, 0)).toEqual({ ok: true, last: false });
    expect(checkRunLimits(MAX_STEPS - 1, 0)).toEqual({ ok: true, last: true });
    expect(checkRunLimits(MAX_STEPS, 0).ok).toBe(false);
    expect(checkRunLimits(2, 310_000, 8, 400_000)).toEqual({ ok: true, last: true });
    expect(checkRunLimits(2, 400_000, 8, 400_000).ok).toBe(false);
  });
});
