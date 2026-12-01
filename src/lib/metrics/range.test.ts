import { describe, expect, it } from "vitest";
import {
  addDays,
  customLabel,
  fetchWindows,
  hrefFor,
  listDays,
  metricsToday,
  parseComparison,
  parseRange,
  parseRangeParams,
  rangeHref,
  resolveCustom,
  resolveRange,
  shiftYears,
} from "./range";

describe("ranges", () => {
  it("parses ?range= with a 30 day default", () => {
    expect(parseRange("7d")).toBe("7d");
    expect(parseRange(["90d"])).toBe("90d");
    expect(parseRange("today")).toBe("today");
    expect(parseRange("1y")).toBe("30d");
    expect(parseRange(undefined)).toBe("30d");
  });

  it("uses whole days ending yesterday and an equal previous period", () => {
    const r = resolveRange("30d", "2026-11-30");
    expect(r).toMatchObject({ start: "2026-10-31", end: "2026-11-29", prevStart: "2026-10-01", prevEnd: "2026-10-30", days: 30, partial: false });
    expect(listDays(r.start, r.end)).toHaveLength(30);
    expect(listDays(r.prevStart!, r.prevEnd!)).toHaveLength(30);
    const w = resolveRange("7d", "2026-03-10");
    expect(w).toMatchObject({ start: "2026-03-03", end: "2026-03-09", prevStart: "2026-02-24", prevEnd: "2026-03-02" });
    expect(resolveRange("90d", "2026-11-30").prevStart).toBe("2026-06-03");
  });

  it("compares today with yesterday and marks it partial", () => {
    expect(resolveRange("today", "2026-01-01")).toMatchObject({
      start: "2026-01-01",
      end: "2026-01-01",
      prevStart: "2025-12-31",
      prevEnd: "2025-12-31",
      partial: true,
      baseline: "yesterday",
    });
  });

  it("does date math across month, year and DST edges", () => {
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(listDays("2026-02-27", "2026-03-01")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
  });

  it("decides today in Los Angeles", () => {
    // 06:00 UTC on Dec 1 is still Nov 30 in Los Angeles.
    expect(metricsToday(new Date("2026-12-01T06:00:00Z"), "America/Los_Angeles")).toBe("2026-11-30");
    expect(metricsToday(new Date("2026-12-01T09:00:00Z"), "America/Los_Angeles")).toBe("2026-12-01");
  });

  it("resolves the calendar presets", () => {
    expect(resolveRange("mtd", "2026-12-01")).toMatchObject({ start: "2026-12-01", end: "2026-12-01", partial: true, label: "This month" });
    expect(resolveRange("mtd", "2026-11-18")).toMatchObject({ start: "2026-11-01", end: "2026-11-18", days: 18, prevStart: "2026-10-14", prevEnd: "2026-10-31" });
    expect(resolveRange("last-month", "2026-03-10")).toMatchObject({ start: "2026-02-01", end: "2026-02-28", days: 28, partial: false, baseline: "prior 28d" });
    expect(resolveRange("last-month", "2026-01-05")).toMatchObject({ start: "2025-12-01", end: "2025-12-31" });
    expect(resolveRange("ytd", "2026-12-01")).toMatchObject({ start: "2026-01-01", end: "2026-12-01", days: 335, granularity: "week" });
    expect(parseRange("ytd")).toBe("ytd");
  });

  it("compares with the same period last year, or with nothing", () => {
    const y = resolveRange("30d", "2026-11-30", "year");
    expect(y).toMatchObject({ start: "2026-10-31", end: "2026-11-29", prevStart: "2025-10-31", prevEnd: "2025-11-29", baseline: "last year" });
    expect(resolveRange("today", "2026-11-30", "year")).toMatchObject({ prevStart: "2025-11-30", prevEnd: "2025-11-30" });
    const n = resolveRange("7d", "2026-11-30", "none");
    expect(n).toMatchObject({ prevStart: null, prevEnd: null, baseline: "", compare: "none" });
    // Leap day maps to Feb 28.
    expect(shiftYears("2028-02-29", -1)).toBe("2027-02-28");
    expect(shiftYears("2027-03-01", -1)).toBe("2026-03-01");
    expect(parseComparison("year")).toBe("year");
    expect(parseComparison("bogus")).toBe("previous");
  });

  it("fetches one window when the periods touch and two when they don't", () => {
    expect(fetchWindows(resolveRange("7d", "2026-11-30"))).toEqual([{ since: "2026-11-16", until: "2026-11-29" }]);
    expect(fetchWindows(resolveRange("7d", "2026-11-30", "none"))).toEqual([{ since: "2026-11-23", until: "2026-11-29" }]);
    expect(fetchWindows(resolveRange("7d", "2026-11-30", "year"))).toEqual([
      { since: "2025-11-23", until: "2025-11-29" },
      { since: "2026-11-23", until: "2026-11-29" },
    ]);
    // A whole year against last year overlaps by a day: one window covering both.
    const long = resolveCustom("2025-12-01", "2026-11-30", "2026-12-01", "year");
    expect(fetchWindows(long)).toEqual([{ since: "2024-12-01", until: "2026-11-30" }]);
  });

  it("switches the chart to weekly after about three months", () => {
    expect(resolveCustom("2026-09-01", "2026-11-30", "2026-12-01").granularity).toBe("day"); // 91 days
    expect(resolveCustom("2026-08-31", "2026-11-30", "2026-12-01").granularity).toBe("day"); // 92 days
    expect(resolveCustom("2026-08-30", "2026-11-30", "2026-12-01").granularity).toBe("week"); // 93 days
  });
});

describe("custom ranges from the URL", () => {
  const today = "2026-12-01";
  it("reads valid dates exactly", () => {
    const { range, notice } = parseRangeParams({ from: "2026-10-05", to: "2026-11-04", compare: "year" }, today);
    expect(notice).toBeNull();
    expect(range).toMatchObject({ key: "2026-10-05_2026-11-04", preset: null, start: "2026-10-05", end: "2026-11-04", days: 31, compare: "year", partial: false });
    expect(range.label).toBe("Oct 5 to Nov 4");
    expect(parseRangeParams({ from: "2026-11-20", to: today }, today).range.partial).toBe(true);
    expect(parseRangeParams({ range: "7d" }, today).range.key).toBe("7d");
  });

  it("falls back with a friendly error for dates it can't use", () => {
    for (const params of [
      { from: "2026-02-30", to: "2026-03-05" },
      { from: "yesterday", to: "2026-03-05" },
      { from: "2026-03-05" },
      { from: "2026-03-05", to: "2026-03-01" },
      { from: "2027-01-01", to: "2027-01-05" },
      { from: "2001-01-01", to: "2001-02-01" },
    ]) {
      const { range, notice } = parseRangeParams({ ...params, range: "7d" }, today);
      expect(notice?.tone).toBe("error");
      expect(range.key).toBe("7d");
    }
    expect(parseRangeParams({ from: "2026-03-05", to: "2026-03-01" }, today).notice?.text).toMatch(/start date is after the end date/);
  });

  it("clamps future end dates and ranges over 366 days, with a note", () => {
    const future = parseRangeParams({ from: "2026-11-20", to: "2026-12-25" }, today);
    expect(future.range).toMatchObject({ start: "2026-11-20", end: today });
    expect(future.notice).toMatchObject({ tone: "info", text: expect.stringMatching(/range ends today/) });
    const long = parseRangeParams({ from: "2024-01-01", to: "2026-06-30" }, today);
    expect(long.range).toMatchObject({ start: "2025-06-30", end: "2026-06-30", days: 366 });
    expect(long.notice?.text).toMatch(/up to 366 days/);
  });

  it("builds links that round-trip", () => {
    expect(rangeHref({ preset: "30d", compare: "previous" })).toBe("/");
    expect(rangeHref({ preset: "7d", compare: "none" })).toBe("/?range=7d&compare=none");
    expect(rangeHref({ from: "2026-01-01", to: "2026-02-01", compare: "year" })).toBe("/?from=2026-01-01&to=2026-02-01&compare=year");
    const r = resolveCustom("2026-01-01", "2026-02-01", today);
    expect(hrefFor(r, "year")).toBe("/?from=2026-01-01&to=2026-02-01&compare=year");
    expect(hrefFor(resolveRange("mtd", today))).toBe("/?range=mtd");
  });

  it("labels ranges in plain words", () => {
    expect(customLabel("2026-11-01", "2026-11-30", today)).toBe("Nov 1 to Nov 30");
    expect(customLabel("2025-11-01", "2025-11-30", today)).toBe("Nov 1 to Nov 30, 2025");
    expect(customLabel("2025-12-01", "2026-11-30", today)).toBe("Dec 1, 2025 to Nov 30, 2026");
    expect(customLabel("2026-11-05", "2026-11-05", today)).toBe("Nov 5");
  });
});
