import { describe, expect, it } from "vitest";
import { computeCostUsd } from "./cost";
import { MODELS } from "./models";

describe("computeCostUsd", () => {
  it("prices plain input and output per million tokens", () => {
    const cost = computeCostUsd(
      { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 },
      MODELS.sonnet.pricing,
    );
    expect(cost).toBeCloseTo(2 + 10, 6);
  });

  it("includes cache read and cache write tokens", () => {
    const cost = computeCostUsd(
      { inputTokens: 1000, outputTokens: 2000, cacheReadTokens: 10_000, cacheWriteTokens: 4000 },
      MODELS.opus.pricing,
    );
    // 1000*4 + 2000*20 + 10000*0.2 + 4000*5 = 4000+40000+2000+20000 = 66000 per 1M
    expect(cost).toBeCloseTo(0.066, 6);
  });

  it("is zero for zero usage", () => {
    expect(
      computeCostUsd(
        { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        MODELS.haiku.pricing,
      ),
    ).toBe(0);
  });

  it("charges cache writes at 1.25x input", () => {
    for (const m of Object.values(MODELS)) {
      expect(m.pricing.cacheWrite).toBeCloseTo(m.pricing.input * 1.25, 9);
    }
  });
});
