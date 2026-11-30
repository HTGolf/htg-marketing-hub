import { describe, expect, it } from "vitest";
import type { Shot } from "@/lib/ai/schemas";
import { groupShotsByScene, shotTotals, splitScene } from "./shots";

const shot = (number: number, scene: string, est_minutes: number, priority: Shot["priority"]): Shot => ({
  number,
  scene,
  framing: "",
  action: "",
  talent: "",
  product: "",
  props: "",
  est_minutes,
  priority,
});

describe("shots", () => {
  const list = [
    shot(1, "Practice green, golden hour", 10, "must"),
    shot(2, "Bunker", 20, "nice"),
    shot(3, "practice green ", 15, "must"),
    shot(4, "Fairway", 84, "nice"),
  ];

  it("splits a scene into place and detail", () => {
    expect(splitScene("Practice green, golden hour")).toEqual({ place: "Practice green", detail: "golden hour" });
    expect(splitScene("Bunker")).toEqual({ place: "Bunker", detail: "" });
  });

  it("groups by place in first-appearance order and keeps numbers", () => {
    const groups = groupShotsByScene(list);
    expect(groups.map((g) => g.scene)).toEqual(["Practice green", "Bunker", "Fairway"]);
    expect(groups[0].shots.map((s) => s.shot.number)).toEqual([1, 3]);
    expect(groups[0].shots[0].detail).toBe("golden hour");
    expect(groups[0].minutes).toBe(25);
  });

  it("totals must-have and nice-to-have minutes", () => {
    expect(shotTotals(list)).toEqual({ must: 25, nice: 104, total: 129, count: 4, mustCount: 2 });
    expect(shotTotals(null)).toEqual({ must: 0, nice: 0, total: 0, count: 0, mustCount: 0 });
  });
});
