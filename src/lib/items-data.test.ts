import { describe, expect, it } from "vitest";
import { itemPatchSchema } from "./items-data";

describe("itemPatchSchema", () => {
  it("trims, clears blanks to null and leaves omitted fields out", () => {
    const r = itemPatchSchema.parse({ shoot_location: "  ", deliverables: " 60s hero ", status: "Planned" });
    expect(r).toEqual({ shoot_location: null, deliverables: "60s hero", status: "Planned" });
    expect("shoot_date" in r && r.shoot_date !== undefined).toBe(false);
  });

  it("rejects bad dates, unknown values and unknown fields", () => {
    expect(itemPatchSchema.safeParse({ shoot_date: "2026-02-30" }).success).toBe(false);
    expect(itemPatchSchema.safeParse({ category: "Billboard" }).success).toBe(false);
    expect(itemPatchSchema.safeParse({ created_by: "x" }).success).toBe(false);
    expect(itemPatchSchema.safeParse({ title: "" }).success).toBe(false);
  });
});
