import { describe, expect, it } from "vitest";
import { MAX_SUGGESTIONS, normalizeSuggestions, readStoredSuggestions, suggestionsSchema } from "./output";

const s = (title: string, impact: "high" | "medium" | "low" = "medium", extra: Partial<{ why: string; action: string }> = {}) => ({
  title,
  why: extra.why ?? `Because of ${title}.`,
  action: extra.action ?? `Do ${title}.`,
  impact,
});

describe("suggestion output clean-up", () => {
  it("keeps complete, unique suggestions, highest impact first, at most five", () => {
    const out = normalizeSuggestions({
      enough_data: true,
      note: "ignored when there is enough data",
      suggestions: [
        s("Lower CPC", "low"),
        s("Fix abandoned carts", "high"),
        s("fix abandoned carts", "high"),
        s("  Empty why ", "medium", { why: "   " }),
        s("Test a new hook", "medium"),
        s("Shift budget", "high"),
        s("Email past buyers", "medium"),
        s("Refresh creative", "low"),
        s("Seventh", "low"),
      ],
    });
    expect(out.note).toBeNull();
    expect(out.suggestions).toHaveLength(MAX_SUGGESTIONS);
    expect(out.suggestions.map((x) => x.title)).toEqual(["Fix abandoned carts", "Shift budget", "Test a new hook", "Email past buyers", "Lower CPC"]);
  });

  it("trims whitespace and clips long text", () => {
    const out = normalizeSuggestions({ enough_data: true, note: "", suggestions: [s("  Spaced   title ", "high", { why: "x".repeat(900) })] });
    expect(out.suggestions[0].title).toBe("Spaced title");
    expect(out.suggestions[0].why.length).toBeLessThanOrEqual(400);
    expect(out.suggestions[0].why.endsWith("…")).toBe(true);
  });

  it("keeps the note when there is too little data, and never returns nothing at all", () => {
    expect(normalizeSuggestions({ enough_data: false, note: "Shopify isn't connected.", suggestions: [] })).toEqual({
      suggestions: [],
      note: "Shopify isn't connected.",
    });
    expect(normalizeSuggestions({ enough_data: true, note: "", suggestions: [] }).note).toMatch(/isn't enough/);
  });

  it("accepts only the documented shape from the model and from storage", () => {
    expect(suggestionsSchema.safeParse({ enough_data: true, note: "", suggestions: [{ ...s("A"), impact: "huge" }] }).success).toBe(false);
    expect(readStoredSuggestions([s("A", "high")])).toHaveLength(1);
    expect(readStoredSuggestions({ not: "a list" })).toEqual([]);
    expect(readStoredSuggestions([{ title: "no why" }])).toEqual([]);
  });
});
