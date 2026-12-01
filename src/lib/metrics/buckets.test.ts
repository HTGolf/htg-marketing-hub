import { describe, expect, it } from "vitest";
import { alignTo, bucketDates, chartBuckets, ratioBy, sumBy } from "./buckets";
import { listDays } from "./range";

describe("chart buckets", () => {
  it("keeps one point per day on short ranges", () => {
    const days = listDays("2026-11-01", "2026-11-03");
    expect(bucketDates(days, "day")).toEqual([
      { start: "2026-11-01", end: "2026-11-01", from: 0, to: 1 },
      { start: "2026-11-02", end: "2026-11-02", from: 1, to: 2 },
      { start: "2026-11-03", end: "2026-11-03", from: 2, to: 3 },
    ]);
  });

  it("groups weeks back from the last day, so only the first week can be short", () => {
    const days = listDays("2025-12-01", "2026-11-30"); // 365 days
    const weeks = bucketDates(days, "week");
    expect(weeks).toHaveLength(53);
    expect(weeks[0]).toEqual({ start: "2025-12-01", end: "2025-12-01", from: 0, to: 1 });
    expect(weeks[52]).toEqual({ start: "2026-11-24", end: "2026-11-30", from: 358, to: 365 });
    expect(weeks.slice(1).every((w) => w.to - w.from === 7)).toBe(true);
  });

  it("sums exactly, so weekly totals add up to the daily total", () => {
    const days = listDays("2026-01-01", "2026-04-30");
    const values = days.map((_, i) => 100.1 + (i % 5) * 0.37);
    const weeks = bucketDates(days, "week");
    const weekly = sumBy(values, weeks);
    const daily = values.reduce((s, v) => s + v, 0);
    expect(weekly.reduce<number>((s, v) => s + (v ?? 0), 0)).toBeCloseTo(daily, 6);
  });

  it("keeps all-missing buckets null and computes ratios from sums", () => {
    const weeks = bucketDates(listDays("2026-01-01", "2026-01-14"), "week");
    expect(sumBy(Array(14).fill(null), weeks)).toEqual([null, null]);
    const clicks = [...Array(7).fill(10), ...Array(7).fill(0)];
    const spend = [...Array(7).fill(5), ...Array(7).fill(1)];
    // 35 spend / 70 clicks = 0.5; no clicks in week two means no ratio, not Infinity.
    expect(ratioBy(spend, clicks, weeks)).toEqual([0.5, null]);
  });

  it("lines a comparison series up with the current one", () => {
    expect(alignTo([1, 2, 3], 2)).toEqual([1, 2]);
    expect(alignTo([1], 3)).toEqual([1, null, null]);
  });

  it("leaves a short leading week out of the chart only", () => {
    const weeks = bucketDates(listDays("2025-12-01", "2026-11-30"), "week");
    expect(chartBuckets(weeks)).toHaveLength(52);
    expect(chartBuckets(weeks)[0].from).toBe(1);
    const even = bucketDates(listDays("2026-01-01", "2026-04-15"), "week"); // 105 days = 15 full weeks
    expect(chartBuckets(even)).toHaveLength(15);
    const daily = bucketDates(listDays("2026-01-01", "2026-01-03"), "day");
    expect(chartBuckets(daily)).toHaveLength(3);
  });
});
