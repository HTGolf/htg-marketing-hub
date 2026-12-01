import { describe, expect, it } from "vitest";
import {
  buildDays,
  dailyRequest,
  formatPosition,
  gscRangeHref,
  gscToday,
  pairRequest,
  parseGscRange,
  parseRows,
  parseSiteEntry,
  parseSiteList,
  positionChange,
  resolveGscRange,
  searchAnalyticsUrl,
  shortPage,
  sitesGetUrl,
  sitesListUrl,
  summarizeDays,
  toPairRows,
  toTopRows,
  topRequest,
} from "./gsc-data";

describe("ranges", () => {
  it("parses ?range=", () => {
    expect(parseGscRange("7d")).toBe("7d");
    expect(parseGscRange(["90d", "7d"])).toBe("90d");
    expect(parseGscRange("30d")).toBe("28d");
    expect(parseGscRange(undefined)).toBe("28d");
  });

  it("ends three days ago and compares with the period just before", () => {
    expect(resolveGscRange("28d", "2026-12-01")).toEqual({
      key: "28d",
      label: "28 days",
      start: "2026-11-01",
      end: "2026-11-28",
      prevStart: "2026-10-04",
      prevEnd: "2026-10-31",
      days: 28,
    });
    const week = resolveGscRange("7d", "2026-03-02");
    expect([week.start, week.end, week.prevStart, week.prevEnd]).toEqual(["2026-02-21", "2026-02-27", "2026-02-14", "2026-02-20"]);
    expect(resolveGscRange("90d", "2026-12-01").days).toBe(90);
  });

  it("links ranges", () => {
    expect(gscRangeHref("28d")).toBe("/seo/search");
    expect(gscRangeHref("7d")).toBe("/seo/search?range=7d");
  });

  it("uses Pacific time for today", () => {
    expect(gscToday(new Date("2026-12-01T06:00:00Z"))).toBe("2026-11-30");
    expect(gscToday(new Date("2026-12-01T09:00:00Z"))).toBe("2026-12-01");
  });
});

describe("requests", () => {
  it("encodes the property in the path", () => {
    expect(searchAnalyticsUrl("sc-domain:harrytaylorgolf.com")).toBe(
      "https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aharrytaylorgolf.com/searchAnalytics/query",
    );
    expect(sitesGetUrl("https://harrytaylorgolf.com/")).toBe("https://www.googleapis.com/webmasters/v3/sites/https%3A%2F%2Fharrytaylorgolf.com%2F");
    expect(sitesListUrl()).toBe("https://www.googleapis.com/webmasters/v3/sites");
  });

  it("asks for both periods by day, and the top 25 queries and pages for the current period", () => {
    const r = resolveGscRange("28d", "2026-12-01");
    expect(dailyRequest(r)).toEqual({ startDate: "2026-10-04", endDate: "2026-11-28", dimensions: ["date"], type: "web", rowLimit: 1000 });
    expect(topRequest(r, "query")).toEqual({ startDate: "2026-11-01", endDate: "2026-11-28", dimensions: ["query"], type: "web", rowLimit: 25 });
    expect(topRequest(r, "page").dimensions).toEqual(["page"]);
    expect(pairRequest(r)).toEqual({ startDate: "2026-11-01", endDate: "2026-11-28", dimensions: ["query", "page"], type: "web", rowLimit: 1000 });
  });

  it("reads query and page pairs, dropping rows without both keys", () => {
    const rows = parseRows({
      rows: [
        { keys: ["golf wedges", "https://x.com/collections/wedges"], clicks: 3, impressions: 90, ctr: 0.033, position: 8 },
        { keys: ["only a query"], clicks: 1, impressions: 5, ctr: 0.2, position: 3 },
      ],
    });
    expect(toPairRows(rows)).toEqual([{ query: "golf wedges", page: "https://x.com/collections/wedges", clicks: 3, impressions: 90, ctr: 0.033, position: 8 }]);
  });
});

describe("parsing", () => {
  it("reads rows and skips junk", () => {
    expect(parseRows({})).toEqual([]);
    expect(parseRows(null)).toEqual([]);
    expect(parseRows({ responseAggregationType: "byProperty" })).toEqual([]);
    expect(
      parseRows({ rows: [{ keys: ["golf"], clicks: 3, impressions: 40, ctr: 0.075, position: 4.2 }, null, { keys: [1], clicks: "x" }] }),
    ).toEqual([
      { keys: ["golf"], clicks: 3, impressions: 40, ctr: 0.075, position: 4.2 },
      { keys: [], clicks: 0, impressions: 0, ctr: 0, position: 0 },
    ]);
  });

  it("fills the days Google leaves out with zero", () => {
    const r = resolveGscRange("7d", "2026-12-01");
    const rows = parseRows({
      rows: [
        { keys: ["2026-11-22"], clicks: 2, impressions: 50, ctr: 0.04, position: 8 },
        { keys: ["2026-11-28"], clicks: 0, impressions: 10, ctr: 0, position: 12 },
        { keys: ["2026-11-15"], clicks: 1, impressions: 20, ctr: 0.05, position: 10 },
      ],
    });
    const { current, previous } = buildDays(r, rows);
    expect(current.map((d) => d.date)).toEqual(["2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28"]);
    expect(current[0]).toEqual({ date: "2026-11-22", clicks: 2, impressions: 50, ctr: 0.04, position: 8 });
    expect(current[1]).toEqual({ date: "2026-11-23", clicks: 0, impressions: 0, ctr: null, position: null });
    expect(previous).toHaveLength(7);
    expect(previous[0]).toEqual({ date: "2026-11-15", clicks: 1, impressions: 20, ctr: 0.05, position: 10 });
  });

  it("keeps the top rows in Google's order", () => {
    const rows = parseRows({ rows: Array.from({ length: 30 }, (_, i) => ({ keys: [`q${i}`], clicks: 30 - i, impressions: 100, ctr: 0.1, position: 3 })) });
    const top = toTopRows(rows);
    expect(top).toHaveLength(25);
    expect(top[0]).toEqual({ key: "q0", clicks: 30, impressions: 100, ctr: 0.1, position: 3 });
  });

  it("reads sites", () => {
    expect(parseSiteEntry({ siteUrl: "sc-domain:a.com", permissionLevel: "siteRestrictedUser" })).toEqual({
      siteUrl: "sc-domain:a.com",
      permissionLevel: "siteRestrictedUser",
    });
    expect(parseSiteEntry({})).toBeNull();
    expect(parseSiteList({})).toEqual([]);
    expect(parseSiteList({ siteEntry: [{ siteUrl: "https://a.com/" }, 4] })).toEqual([{ siteUrl: "https://a.com/", permissionLevel: "" }]);
  });
});

describe("comparison maths", () => {
  const day = (clicks: number, impressions: number, position: number | null) => ({
    date: "2026-11-01",
    clicks,
    impressions,
    ctr: impressions ? clicks / impressions : null,
    position,
  });

  it("totals clicks and impressions, CTR from the sums and position weighted by impressions", () => {
    const t = summarizeDays([day(10, 100, 2), day(0, 300, 10), day(0, 0, null)]);
    expect(t.clicks).toBe(10);
    expect(t.impressions).toBe(400);
    expect(t.ctr).toBeCloseTo(0.025);
    expect(t.position).toBeCloseTo(8);
  });

  it("has no rate or position without impressions", () => {
    expect(summarizeDays([])).toEqual({ clicks: 0, impressions: 0, ctr: null, position: null });
  });

  it("treats a lower position as better", () => {
    expect(positionChange(9.1, 12.4)).toEqual({ places: 3.3, text: "3.3 places", direction: "up", tone: "good" });
    expect(positionChange(5, 4)).toEqual({ places: -1, text: "1.0 place", direction: "down", tone: "bad" });
    expect(positionChange(4.02, 4)).toEqual({ places: 0, text: "±0 places", direction: "flat", tone: "neutral" });
    expect(positionChange(null, 4)).toBeNull();
  });

  it("formats positions and pages", () => {
    expect(formatPosition(4.234)).toBe("4.2");
    expect(formatPosition(null)).toBe("—");
    expect(formatPosition(0)).toBe("—");
    expect(shortPage("https://harrytaylorgolf.com/products/junior-set?variant=1")).toBe("/products/junior-set?variant=1");
    expect(shortPage("https://harrytaylorgolf.com/")).toBe("harrytaylorgolf.com/");
    expect(shortPage("not a url")).toBe("not a url");
  });
});
