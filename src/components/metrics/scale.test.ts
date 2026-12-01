import { describe, expect, it } from "vitest";
import { moneyAxis } from "@/lib/metrics/format";
import { niceScale, niceStep, position, sparkDomain, unit } from "./scale";

const labels = (values: (number | null)[]) => {
  const s = niceScale(values);
  return s.ticks.map((t) => moneyAxis(t, "USD", s.decimals));
};
const unique = (xs: string[]) => new Set(xs).size === xs.length;

describe("niceScale", () => {
  it("rounds a normal range out to nice steps from zero", () => {
    const s = niceScale([120, 340.25, 410]);
    expect(s.min).toBe(0);
    expect(s.ticks).toEqual([0, 100, 200, 300, 400, 500]);
    expect(s.decimals).toBe(0);
  });

  it("goes below zero for refund days, with zero as a tick and every value inside", () => {
    const data = [0, 0, -45, 0, 15, 0];
    const s = niceScale(data);
    expect(s.min).toBeLessThanOrEqual(-45);
    expect(s.max).toBeGreaterThanOrEqual(15);
    expect(s.ticks).toContain(0);
    for (const v of data) expect(position(v, s.min, s.max)).toBeGreaterThanOrEqual(0);
    for (const v of data) expect(position(v, s.min, s.max)).toBeLessThanOrEqual(1);
    expect(labels(data)).toEqual(["-$60", "-$40", "-$20", "$0", "$20"]);
  });

  it("uses cents when the range is tiny, never duplicate labels", () => {
    const l = labels([0.2, 0.9, 1]);
    expect(unique(l)).toBe(true);
    expect(l).toEqual(["$0.00", "$0.25", "$0.50", "$0.75", "$1.00"]);
    expect(unique(labels([0.01, 0.03]))).toBe(true);
    expect(unique(labels([2.6, 3.1]))).toBe(true);
  });

  it("handles all zero and no data as 0 to 1", () => {
    for (const data of [[0, 0, 0], [], [null, null]]) {
      const s = niceScale(data);
      expect(s.min).toBe(0);
      expect(s.max).toBe(1);
      expect(unique(labels(data))).toBe(true);
    }
  });

  it("handles a single point", () => {
    const s = niceScale([42]);
    expect(s.min).toBe(0);
    expect(s.max).toBeGreaterThanOrEqual(42);
    expect(s.ticks.length).toBeGreaterThanOrEqual(2);
  });

  it("handles all negative data with zero on top", () => {
    const s = niceScale([-30, -5, -12]);
    expect(s.max).toBe(0);
    expect(s.min).toBeLessThanOrEqual(-30);
    expect(labels([-30, -5, -12]).at(-1)).toBe("$0");
    expect(labels([-30, -5, -12])[0]).toMatch(/^-\$\d+$/);
  });

  it("keeps one huge outlier in range with few, distinct ticks", () => {
    const data = [50, 60, 55, 250_000, 52];
    const s = niceScale(data);
    expect(s.max).toBeGreaterThanOrEqual(250_000);
    expect(s.ticks.length).toBeLessThanOrEqual(6);
    expect(unique(labels(data))).toBe(true);
  });

  it("never has more than count + 2 ticks and steps evenly", () => {
    for (const data of [[-1, 999], [-0.07, 0.03], [3, 7], [-12345, 67890], [0.5]]) {
      const s = niceScale(data);
      expect(s.ticks.length).toBeLessThanOrEqual(6);
      for (let i = 1; i < s.ticks.length; i++) expect(s.ticks[i] - s.ticks[i - 1]).toBeCloseTo(s.step, 6);
      expect(unique(labels(data))).toBe(true);
    }
  });

  it("ignores NaN and Infinity", () => {
    const s = niceScale([NaN, Infinity, -Infinity, 10]);
    expect(s.min).toBe(0);
    expect(s.max).toBeGreaterThanOrEqual(10);
  });
});

describe("niceStep", () => {
  it("picks 1, 2, 2.5, 5 times a power of ten, at least a cent", () => {
    expect(niceStep(0.3)).toBe(0.5);
    expect(niceStep(110)).toBe(200);
    expect(niceStep(2.2)).toBe(2.5);
    expect(niceStep(0.0001)).toBe(0.01);
  });
});

describe("sparkDomain and unit", () => {
  it("includes zero and negative days", () => {
    expect(sparkDomain([0, -45, 15])).toEqual({ min: -45, max: 15 });
    expect(sparkDomain([3, 5])).toEqual({ min: 0, max: 5 });
    expect(sparkDomain([0, 0])).toEqual({ min: 0, max: 1 });
  });
  it("clamps and maps NaN to 0", () => {
    expect(unit(NaN)).toBe(0);
    expect(unit(Infinity)).toBe(0);
    expect(unit(2)).toBe(1);
    expect(unit(-1)).toBe(0);
  });
});

describe("moneyAxis", () => {
  it("formats negatives like -$30 and large values compactly", () => {
    expect(moneyAxis(-30)).toBe("-$30");
    expect(moneyAxis(0.25, "USD", 2)).toBe("$0.25");
    expect(moneyAxis(12_500)).toBe("$12.5k");
    expect(moneyAxis(1_250_000)).toBe("$1.25M");
  });
});
