import { describe, expect, it } from "vitest";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "./run";

describe("AI configuration check", () => {
  it("detects a missing or blank key", () => {
    expect(isAiConfigured({})).toBe(false);
    expect(isAiConfigured({ ANTHROPIC_API_KEY: "   " })).toBe(false);
    expect(isAiConfigured({ ANTHROPIC_API_KEY: "sk-test" })).toBe(true);
  });

  it("uses a plain message for the team", () => {
    expect(AI_NOT_CONNECTED_MESSAGE).toBe("AI isn't connected yet. Add ANTHROPIC_API_KEY in Vercel and redeploy.");
  });
});
