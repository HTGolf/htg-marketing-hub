import { describe, expect, it } from "vitest";
import { buildCreativeDirectorUser } from "@/lib/ai/prompts/creative-director";
import {
  addClarifications,
  briefFields,
  briefFromForm,
  briefSchema,
  briefStrength,
  cleanBrief,
  formatBriefForPrompt,
  mergeBrief,
} from "./brief";

describe("briefStrength", () => {
  it("is Minimal when empty or nearly empty", () => {
    expect(briefStrength(null)).toEqual({ level: "Minimal", filled: 0, total: 11 });
    expect(briefStrength({ goal: "Sell sets", audience: "  " }).level).toBe("Minimal");
    expect(briefStrength({ goal: "a", tone: "b" }).level).toBe("Minimal");
  });

  it("is Good from three fields", () => {
    expect(briefStrength({ goal: "a", tone: "b", notes: "c" })).toMatchObject({ level: "Good", filled: 3 });
  });

  it("is In depth from seven fields including goal, audience and key message", () => {
    const seven = { goal: "a", audience: "b", key_message: "c", tone: "d", must_include: "e", must_avoid: "f", placements: "g" };
    expect(briefStrength(seven).level).toBe("In depth");
    const noCore = { tone: "d", must_include: "e", must_avoid: "f", placements: "g", format: "h", talent: "i", constraints: "j" };
    expect(briefStrength(noCore).level).toBe("Good");
  });

  it("does not count clarifications as fields", () => {
    expect(briefStrength({ clarifications: [{ question: "q", answer: "a" }] }).filled).toBe(0);
  });
});

describe("brief helpers", () => {
  it("adapts the length field to the category", () => {
    const label = (c: Parameters<typeof briefFields>[0]) => briefFields(c).find((f) => f.key === "format")!.label;
    expect(label("Commercial")).toBe("Length");
    expect(label("Social ad")).toBe("Length");
    expect(label("Email")).toBe("Format");
    expect(label("Photo shoot")).toBe("Shot count or format");
    expect(briefFields("Commercial", "Junior Sets").find((f) => f.key === "audience")!.placeholder).toMatch(/Parents/);
  });

  it("reads the form, trimming and dropping blanks", () => {
    const form = new Map<string, string>([
      ["brief_goal", "  Sell 3-wedge sets "],
      ["brief_tone", ""],
      ["brief_unknown", "x"],
    ]);
    expect(briefFromForm(form)).toEqual({ goal: "Sell 3-wedge sets" });
    expect(briefFromForm(new Map())).toBeNull();
  });

  it("merges partial updates, clearing with null or blank, and keeps clarifications", () => {
    const current = { goal: "a", tone: "b", clarifications: [{ question: "Q?", answer: "A" }] };
    expect(mergeBrief(current, { tone: null, audience: "Parents", goal: " " })).toEqual({
      audience: "Parents",
      clarifications: [{ question: "Q?", answer: "A" }],
    });
    expect(mergeBrief({ goal: "a" }, { goal: null })).toBeNull();
  });

  it("adds clarifications, replacing a repeated question", () => {
    const b = addClarifications({ goal: "g", clarifications: [{ question: "Where will it run?", answer: "" }] }, [
      { question: "where will it  run?", answer: "Reels" },
      { question: "Who is the talent?", answer: "" },
    ]);
    expect(b?.clarifications).toEqual([
      { question: "where will it  run?", answer: "Reels" },
      { question: "Who is the talent?", answer: "" },
    ]);
  });

  it("validates stored briefs and caps field length", () => {
    expect(briefSchema.safeParse({ goal: "x".repeat(1001) }).success).toBe(false);
    expect(briefSchema.parse({ goal: "a", extra: 1 })).toEqual({ goal: "a" });
    expect(cleanBrief({ goal: " ", clarifications: [] })).toBeNull();
  });
});

describe("formatBriefForPrompt", () => {
  it("says when there is no brief", () => {
    expect(formatBriefForPrompt(null)).toBe("BRIEF FROM THE TEAM: (none given beyond the idea)");
  });

  it("lists filled fields in order, then answered and skipped questions", () => {
    const text = formatBriefForPrompt({
      tone: "Calm",
      goal: "More fitting quizzes",
      clarifications: [
        { question: "Where will it run?", answer: "Instagram Reels" },
        { question: "Any talent?", answer: "" },
      ],
    });
    expect(text).toBe(
      [
        "BRIEF FROM THE TEAM",
        "Goal: More fitting quizzes",
        "Tone and feel: Calm",
        "",
        "CLARIFICATIONS (questions the team already answered)",
        "Q: Where will it run?",
        "A: Instagram Reels",
        "",
        "QUESTIONS ALREADY ASKED THAT THE TEAM CHOSE TO SKIP (use your judgement; do not ask again)",
        "- Any talent?",
      ].join("\n"),
    );
  });

  it("reaches the Creative Director prompt", () => {
    const user = buildCreativeDirectorUser(
      {
        title: "T",
        category: "Commercial",
        product_line: "Wedges",
        idea: "I",
        shoot_date: null,
        shoot_location: null,
        deliverables: null,
        brief: { audience: "Serious golfers", clarifications: [{ question: "Length?", answer: "30s" }] },
        concept: null,
        locations: null,
        shot_list: null,
      },
      ["concept"],
    );
    expect(user).toContain("Audience: Serious golfers");
    expect(user).toContain("Q: Length?\nA: 30s");
  });
});
