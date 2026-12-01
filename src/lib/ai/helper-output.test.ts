import { describe, expect, it } from "vitest";
import { intakeSchema, normalizeIntake, normalizeQueries } from "./helper-output";

const q = (id: string, question: string, suggestions: string[] = []) => ({ id, question, why: "Changes the plan.", suggestions });

describe("normalizeIntake", () => {
  it("returns ready with no questions when the model says ready", () => {
    expect(normalizeIntake({ ready: true, questions: [q("a", "Where?")] }, null)).toEqual({ ready: true, questions: [] });
  });

  it("keeps at most four questions and drops ones already asked", () => {
    const out = normalizeIntake(
      {
        ready: false,
        questions: [q("where", "Where will it run?"), q("who", "Who is it for?"), q("len", "How long?"), q("tal", "Talent?"), q("x", "Fifth?")],
      },
      { clarifications: [{ question: "who is it  FOR?", answer: "" }] },
    );
    expect(out.ready).toBe(false);
    expect(out.questions.map((x) => x.id)).toEqual(["where", "len", "tal", "x"]);
  });

  it("is ready when every question was filtered out", () => {
    expect(normalizeIntake({ ready: false, questions: [q("a", "  ")] }, null)).toEqual({ ready: true, questions: [] });
  });

  it("cleans ids and suggestions", () => {
    const out = normalizeIntake({ ready: false, questions: [q("Where it runs!", "Where?", [" Reels ", "Reels", "", "x".repeat(81), "TV", "YouTube", "Email"]), q("where_it_runs_", "Again?")] }, null);
    expect(out.questions[0].id).toBe("where_it_runs_");
    expect(out.questions[0].suggestions).toEqual(["Reels", "TV", "YouTube", "Email"]);
    expect(out.questions[1].id).not.toBe(out.questions[0].id);
  });

  it("matches the structured output schema", () => {
    expect(intakeSchema.safeParse({ ready: true, questions: [] }).success).toBe(true);
    expect(intakeSchema.safeParse({ ready: "yes", questions: [] }).success).toBe(false);
  });
});

describe("normalizeQueries", () => {
  it("keeps six unique, operator-free queries", () => {
    expect(
      normalizeQueries(['"golden hour" bunker', "golden hour bunker", "site:pinterest.com junior golfer", "a", "b", "c", "d", "e", "f"]),
    ).toEqual(["golden hour bunker", "junior golfer", "a", "b", "c", "d"]);
  });
});
