import { describe, expect, it } from "vitest";
import {
  daysBetween,
  timeAgo,
  formatBudget,
  formatDate,
  formatLongDay,
  formatMinutes,
  formatUsd,
  nextMonthStart,
  relativeDays,
  relativeFromToday,
  todayIso,
} from "./format";

describe("dates", () => {
  it("formats calendar dates without time-zone drift", () => {
    expect(formatDate("2026-12-13")).toBe("Dec 13, 2026");
    expect(formatDate("2027-01-01")).toBe("Jan 1, 2027");
    expect(formatDate(null)).toBe("");
    expect(formatLongDay("2026-11-30")).toBe("Monday, Nov 30");
  });

  it("counts whole days and phrases them", () => {
    expect(daysBetween("2026-11-30", "2026-12-13")).toBe(13);
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2); // across a DST change
    expect(relativeDays(13)).toBe("in 13 days");
    expect(relativeDays(1)).toBe("tomorrow");
    expect(relativeDays(0)).toBe("today");
    expect(relativeDays(-3)).toBe("3 days ago");
    expect(relativeFromToday("2026-11-30", "2026-12-13")).toBe("in 13 days");
    expect(relativeFromToday("2026-11-30", null)).toBe("");
  });

  it("takes today from the app time zone", () => {
    // 03:00 UTC on Dec 1 is still Nov 30 in New York.
    expect(todayIso(new Date("2026-12-01T03:00:00Z"), "America/New_York")).toBe("2026-11-30");
    expect(todayIso(new Date("2026-12-01T03:00:00Z"), "UTC")).toBe("2026-12-01");
  });

  it("finds the next month start", () => {
    expect(nextMonthStart("2026-11-30")).toBe("2026-12-01");
    expect(nextMonthStart("2026-12-05")).toBe("2027-01-01");
  });
});

describe("money and time", () => {
  it("formats money for humans", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(1234.5)).toBe("$1,234.50");
    expect(formatBudget(200)).toBe("$200");
    expect(formatBudget(150.5)).toBe("$150.50");
  });

  it("formats minutes as hours and minutes", () => {
    expect(formatMinutes(129)).toBe("2 h 9 min");
    expect(formatMinutes(40)).toBe("40 min");
    expect(formatMinutes(120)).toBe("2 h");
    expect(formatMinutes(0)).toBe("0 min");
  });
});

describe("timeAgo", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  it("reads like a person would say it", () => {
    expect(timeAgo("2026-12-01T11:59:30Z", now)).toBe("just now");
    expect(timeAgo("2026-12-01T11:59:00Z", now)).toBe("1 minute ago");
    expect(timeAgo("2026-12-01T11:15:00Z", now)).toBe("45 minutes ago");
    expect(timeAgo("2026-12-01T09:00:00Z", now)).toBe("3 hours ago");
    expect(timeAgo("2026-11-30T10:00:00Z", now)).toBe("yesterday");
    expect(timeAgo("2026-11-10T10:00:00Z", now)).toBe("Nov 10");
    expect(timeAgo("not a date", now)).toBe("");
  });
});
