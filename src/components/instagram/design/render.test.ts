import { describe, expect, it } from "vitest";
import { NO_ADJUST } from "@/lib/instagram/design";
import { hitsBox, imageFilter } from "./render";

describe("hitsBox", () => {
  const box = { x: 0.4, y: 0.45, w: 0.2, h: 0.1 };
  it("hits inside and misses outside an unrotated box", () => {
    expect(hitsBox(box, 0, 0.5, 0.5, 1000, 1000)).toBe(true);
    expect(hitsBox(box, 0, 0.5, 0.3, 1000, 1000)).toBe(false);
  });
  it("follows the rotation", () => {
    // Turned 90°, the wide box stands tall: a point above the centre is now inside, one to the side is not.
    expect(hitsBox(box, 90, 0.5, 0.42, 1000, 1000)).toBe(true);
    expect(hitsBox(box, 90, 0.58, 0.5, 1000, 1000)).toBe(false);
  });
});

describe("imageFilter", () => {
  it("is none for an untouched photo and lists each change", () => {
    expect(imageFilter(NO_ADJUST, 1080)).toBe("none");
    expect(imageFilter({ ...NO_ADJUST, brightness: 1.2, grayscale: true, blur: 0.01 }, 1000)).toBe("brightness(1.2) grayscale(1) blur(10.00px)");
  });
});
