import { describe, expect, it } from "vitest";
import {
  brandCheckSchema,
  conceptSchema,
  creativeOutputSchema,
  locationsEditSchema,
  locationsSchema,
  newItemSchema,
  shotSchema,
} from "./schemas";

const loc = { name: "a", why_it_fits: "b", what_to_shoot: "c", check_before_booking: "d" };
const shot = {
  number: 1,
  scene: "s",
  framing: "f",
  action: "a",
  talent: "t",
  product: "p",
  props: "pr",
  est_minutes: 10,
  priority: "must" as const,
};
const concept = {
  hook: "h",
  story: "s",
  key_message: "k",
  proof: "p",
  call_to_action: "c",
  tone_notes: "t",
};

describe("schemas", () => {
  it("requires exactly 3 locations from the model but allows edits to change the count", () => {
    expect(locationsSchema.safeParse([loc, loc, loc]).success).toBe(true);
    expect(locationsSchema.safeParse([loc, loc]).success).toBe(false);
    expect(locationsEditSchema.safeParse([loc]).success).toBe(true);
  });

  it("validates shots and rejects bad priority", () => {
    expect(shotSchema.safeParse(shot).success).toBe(true);
    expect(shotSchema.safeParse({ ...shot, priority: "maybe" }).success).toBe(false);
    expect(shotSchema.safeParse({ ...shot, est_minutes: -1 }).success).toBe(false);
  });

  it("requires every concept field", () => {
    expect(conceptSchema.safeParse(concept).success).toBe(true);
    const { hook: _hook, ...rest } = concept;
    void _hook;
    expect(conceptSchema.safeParse(rest).success).toBe(false);
  });

  it("builds the output schema only for requested sections", () => {
    const only = creativeOutputSchema(["concept"]);
    expect(only.safeParse({ concept }).success).toBe(true);
    expect(only.safeParse({}).success).toBe(false);
    const all = creativeOutputSchema(["concept", "locations", "shot_list"]);
    expect(all.safeParse({ concept, locations: [loc, loc, loc], shot_list: [shot] }).success).toBe(true);
    expect(all.safeParse({ concept, locations: [loc], shot_list: [shot] }).success).toBe(false);
  });

  it("validates the brand check verdict", () => {
    expect(brandCheckSchema.safeParse({ verdict: "pass", notes: [] }).success).toBe(true);
    expect(
      brandCheckSchema.safeParse({
        verdict: "flag",
        notes: [{ rule: "r", issue: "i", suggestion: "s" }],
      }).success,
    ).toBe(true);
    expect(brandCheckSchema.safeParse({ verdict: "maybe", notes: [] }).success).toBe(false);
  });

  it("normalises the new item form", () => {
    const r = newItemSchema.parse({
      title: " Junior commercial ",
      category: "Commercial",
      product_line: "Junior Sets",
      idea: "",
      shoot_date: "",
      shoot_location: "",
      deliverables: "30s hero",
    });
    expect(r.title).toBe("Junior commercial");
    expect(r.shoot_date).toBeNull();
    expect(r.deliverables).toBe("30s hero");
    expect(newItemSchema.safeParse({ title: "", category: "Commercial", product_line: "Wedges" }).success).toBe(
      false,
    );
  });
});
