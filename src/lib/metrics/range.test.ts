import { describe, expect, it } from "vitest";
import { addDays, listDays, metricsToday, parseRange, resolveRange } from "./range";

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
    expect(listDays(r.prevStart, r.prevEnd)).toHaveLength(30);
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
});
