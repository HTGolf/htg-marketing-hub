import { describe, expect, it } from "vitest";
import { normalizeAiDesigns, type AiDesignOutput } from "./ai-design";
import { designSchema } from "./design";

const base = {
  type: "text" as const, x: 0, y: 0, w: 100, h: 100, text: "", role: "body" as const, font: "sans" as const, weight: 400, size_px: 36, color: "#FFFFFF",
  align: "left" as const, uppercase: false, letter_spacing_em: 0, line_height: 1.2, tag_color: "", tag_filled: false, shape: "rect" as const, opacity: 1, corner_radius_px: 0,
};

describe("normalizeAiDesigns", () => {
  it("turns pixel layers into a valid design for the ratio", () => {
    const out: AiDesignOutput = {
      slides: [
        {
          name: "Ink", why: "Bold.", background: "#0a0a0a", photo_prompt: "A wedge on turf",
          layers: [
            { ...base, type: "photo", w: 1080, h: 1350, corner_radius_px: 4 },
            { ...base, x: 76, y: 900, w: 920, h: 200, text: "Find your fit", role: "headline", font: "display", weight: 900, size_px: 108, uppercase: true, letter_spacing_em: -0.02 },
            { ...base, x: 76, y: 860, w: 400, h: 30, text: "Fitting", role: "tag", font: "mono", tag_color: "#BC133E", tag_filled: true },
            { ...base, type: "shape", shape: "line", x: 76, y: 1200, w: 920, h: 0, color: "red" },
            { ...base, text: "   " },
          ],
        },
      ],
    };
    const [o] = normalizeAiDesigns(out, "4:5");
    expect(designSchema.safeParse(o.design).success).toBe(true);
    expect(o.design.background).toBe("#0A0A0A");
    expect(o.design.layers).toHaveLength(4);
    const [photo, head, tag, line] = o.design.layers;
    expect(photo.type).toBe("image");
    expect(photo.box).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    if (head.type !== "text") throw new Error("text");
    expect(head.weight).toBe(700); // Space Grotesk tops out at 700
    expect(head.size).toBeCloseTo(0.1);
    expect(head.box.y).toBeCloseTo(900 / 1350);
    if (tag.type !== "text") throw new Error("text");
    expect(tag.pill).toEqual({ color: "#BC133E", outline: false, radius: 0.15, pad: 1 });
    if (line.type !== "shape") throw new Error("shape");
    expect(line.color).toBe("#0A0A0A"); // a colour name isn't a hex, so it falls back
    expect(line.box.h).toBeGreaterThan(0);
    expect(o.photoPrompt).toBe("A wedge on turf");
  });

  it("keeps at most three options and drops empty ones", () => {
    const empty = { name: "", why: "", background: "#FFFFFF", photo_prompt: "x", layers: [] };
    const one = { ...empty, layers: [{ ...base, text: "Hi" }] };
    const opts = normalizeAiDesigns({ slides: [empty, one, one, one, one] }, "1:1");
    expect(opts).toHaveLength(2);
    expect(opts[0].name).toBe("Option 1");
    expect(opts[0].photoPrompt).toBe(""); // no photo frame
  });
});
