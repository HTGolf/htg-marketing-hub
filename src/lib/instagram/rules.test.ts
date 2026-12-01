import { describe, expect, it } from "vitest";
import {
  OUTPUT_SIZE,
  RATIO_VALUE,
  captionStats,
  countHashtags,
  countMentions,
  cropAround,
  cropStyle,
  gridPlacement,
  isAllowedRatio,
  isLowResolution,
  moveCrop,
  normalizeCrop,
  pixelRect,
  postProblems,
  truncateCaption,
} from "./rules";
import { CROP_RATIOS } from "./types";

describe("caption counts", () => {
  it("counts hashtags and mentions like Instagram links them", () => {
    expect(countHashtags("#golf #juniorgolf and #2026wedges")).toBe(3);
    expect(countHashtags("issue #1 is fine but # alone and a#b are not")).toBe(0);
    expect(countHashtags("café#nope, (#yes) #ünïcode")).toBe(2);
    expect(countMentions("@harrytaylorgolf with @a.b_c, mail me@example.com")).toBe(2);
  });

  it("flags captions over 2,200 characters, 30 hashtags or 20 @ tags", () => {
    expect(captionStats("a".repeat(2200)).problems).toEqual([]);
    expect(captionStats("a".repeat(2201)).problems[0]).toMatch(/1 characters over/);
    expect(captionStats(Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" ")).problems[0]).toMatch(/30 hashtags; this caption has 31/);
    expect(captionStats(Array.from({ length: 21 }, (_, i) => `@u${i}`).join(" ")).problems[0]).toMatch(/20 @ tags/);
  });

  it("counts an emoji as one character", () => {
    expect(captionStats("⛳️".repeat(1)).length).toBe(2); // flag + variation selector are two code points
    expect(captionStats("🏌").length).toBe(1);
  });
});

describe("feed truncation", () => {
  it("keeps short captions whole", () => {
    expect(truncateCaption("New wedges are here.")).toEqual({ text: "New wedges are here.", truncated: false });
  });

  it("cuts long captions near 125 characters at a word boundary", () => {
    const words = "Spin control that holds the green on every approach shot you hit this season ".repeat(4);
    const t = truncateCaption(words);
    expect(t.truncated).toBe(true);
    expect([...t.text].length).toBeLessThanOrEqual(125);
    expect(t.text.endsWith(" ")).toBe(false);
    expect(words.startsWith(t.text)).toBe(true);
    expect(words[t.text.length]).toBe(" ");
  });

  it("shows at most two lines", () => {
    expect(truncateCaption("Line one\nLine two\nLine three")).toEqual({ text: "Line one\nLine two", truncated: true });
  });
});

describe("crop maths", () => {
  it("centres the largest crop of each ratio", () => {
    expect(cropAround(1600, 1000, "1:1")).toEqual({ x: 0.1875, y: 0, w: 0.625, h: 1 });
    const portrait = cropAround(1000, 1600, "1.91:1");
    expect(portrait.w).toBe(1);
    expect(portrait.y + portrait.h / 2).toBeCloseTo(0.5);
  });

  it("every crop has exactly the ratio's shape in pixels", () => {
    for (const ratio of CROP_RATIOS) {
      for (const [w, h] of [[1600, 1000], [1000, 1600], [4032, 3024], [1080, 1080]]) {
        const c = cropAround(w, h, ratio, 1.7, 0.2, 0.8);
        expect((c.w * w) / (c.h * h)).toBeCloseTo(RATIO_VALUE[ratio], 6);
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.x + c.w).toBeLessThanOrEqual(1 + 1e-9);
        const rect = pixelRect(w, h, ratio, c);
        expect(rect.left + rect.width).toBeLessThanOrEqual(w);
        expect(rect.top + rect.height).toBeLessThanOrEqual(h);
        expect(Math.abs(rect.width / rect.height - RATIO_VALUE[ratio])).toBeLessThan(0.01);
      }
    }
  });

  it("repairs broken crops and keeps moved crops inside the image", () => {
    expect(normalizeCrop(1600, 1000, "4:5", null)).toEqual(cropAround(1600, 1000, "4:5"));
    expect(normalizeCrop(1600, 1000, "4:5", { x: Number.NaN, y: 0, w: 1, h: 1 })).toEqual(cropAround(1600, 1000, "4:5"));
    const moved = moveCrop(cropAround(1600, 1000, "1:1"), 5, -5);
    expect(moved.x + moved.w).toBeCloseTo(1);
    expect(moved.y).toBe(0);
  });

  it("keeps the centre when the ratio changes, and a full crop stays full", () => {
    const c = cropAround(2000, 2000, "1:1", 2, 0.3, 0.3);
    const n = normalizeCrop(2000, 2000, "4:5", c);
    expect(n.x + n.w / 2).toBeCloseTo(0.3);
    expect(n.w).toBeCloseTo(0.5);
    expect(normalizeCrop(1600, 1000, "1:1", cropAround(1600, 1000, "4:5"))).toEqual(cropAround(1600, 1000, "1:1"));
  });

  it("outputs sizes inside Instagram's 4:5 to 1.91:1 range", () => {
    for (const s of Object.values(OUTPUT_SIZE)) expect(isAllowedRatio(s.width, s.height)).toBe(true);
    expect(isAllowedRatio(1080, 1440)).toBe(false);
    expect(isAllowedRatio(1080, 565)).toBe(false);
  });

  it("warns about small crops", () => {
    expect(isLowResolution(800, 800, "1:1", cropAround(800, 800, "1:1"))).toBe(true);
    expect(isLowResolution(3000, 3000, "1:1", cropAround(3000, 3000, "1:1"))).toBe(false);
  });

  it("CSS shows exactly the crop", () => {
    expect(cropStyle({ x: 0.25, y: 0, w: 0.5, h: 1 })).toEqual({ width: "200.0000%", height: "100.0000%", left: "-50.0000%", top: "0.0000%" });
  });

  it("grid tiles (3:4) trim the sides of every allowed ratio", () => {
    expect(gridPlacement("4:5").hiddenShare).toBeCloseTo(1 - 0.75 / 0.8);
    expect(gridPlacement("1:1").width).toBe("133.3333%");
    expect(gridPlacement("1.91:1").hiddenShare).toBeGreaterThan(0.6);
  });
});

describe("readiness", () => {
  const img = { kind: "image" as const };
  it("needs one photo for feed and 2 to 10 for a carousel", () => {
    expect(postProblems({ format: "feed", caption: "", media: [img] })).toEqual([]);
    expect(postProblems({ format: "feed", caption: "", media: [] })).toEqual(["Add a photo."]);
    expect(postProblems({ format: "feed", caption: "", media: [img, img] })[0]).toMatch(/Switch to carousel/);
    expect(postProblems({ format: "carousel", caption: "", media: [img] })[0]).toMatch(/at least 2/);
    expect(postProblems({ format: "carousel", caption: "", media: Array(11).fill(img) })[0]).toMatch(/up to 10/);
    expect(postProblems({ format: "reel", caption: "", media: [img] })[0]).toMatch(/Reels/);
  });
});
