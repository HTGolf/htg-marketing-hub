import { describe, expect, it } from "vitest";
import { brandGuardrails, extractSection } from "./brand";
import { formatMinutes, totalMinutes } from "./pdf/brief";

const md = `# Title

## Creative Tone
Tell stories. Avoid hard-sell.

## Do Not
- Compete on discounts
- Imitate other brands

## Next
x`;

describe("brand helpers", () => {
  it("extracts a section body", () => {
    expect(extractSection(md, "Creative Tone")).toBe("Tell stories. Avoid hard-sell.");
    expect(extractSection(md, "Missing")).toBe("");
  });

  it("builds guardrails from tone and do-not bullets", () => {
    const g = brandGuardrails(md);
    expect(g.tone).toContain("Tell stories");
    expect(g.doNots).toEqual(["Compete on discounts", "Imitate other brands"]);
  });

  it("totals shot minutes", () => {
    expect(totalMinutes([{ est_minutes: 20 }, { est_minutes: 45 }])).toBe(65);
    expect(totalMinutes(null)).toBe(0);
    expect(formatMinutes(65)).toBe("1 h 5 min");
  });
});
