import { describe, expect, it } from "vitest";
import { isDue, latestSlot, nextRunDate, scheduleFromRow, slotAfter, teamDate, weekdayOf, type Schedule } from "./schedule";

// The cron fires at 14:00 UTC: 06:00 PST in winter, 07:00 PDT in summer.
const tick = (date: string) => new Date(`${date}T14:20:00Z`);
const daily: Schedule = { kind: "daily" };
const mondays: Schedule = { kind: "weekly", weekday: 1 };

describe("team dates across daylight saving (America/Los_Angeles)", () => {
  it("puts the cron tick on the same Los Angeles day on both sides of each change", () => {
    // DST starts Sunday 2026-03-08, ends Sunday 2026-11-01.
    for (const d of ["2026-03-07", "2026-03-08", "2026-03-09", "2026-10-31", "2026-11-01", "2026-11-02"]) {
      expect(teamDate(tick(d))).toBe(d);
    }
  });

  it("rolls over at local midnight, not UTC midnight", () => {
    expect(teamDate(new Date("2026-03-08T07:59:00Z"))).toBe("2026-03-07"); // 23:59 PST
    expect(teamDate(new Date("2026-03-08T08:00:00Z"))).toBe("2026-03-08"); // 00:00 PST
    expect(teamDate(new Date("2026-11-01T06:59:00Z"))).toBe("2026-10-31"); // 23:59 PDT
    expect(teamDate(new Date("2026-11-02T07:59:00Z"))).toBe("2026-11-01"); // 23:59 PST
    expect(teamDate(new Date("2026-11-02T08:00:00Z"))).toBe("2026-11-02");
  });

  it("weekdays come from the calendar date", () => {
    expect(weekdayOf("2026-03-08")).toBe(0);
    expect(weekdayOf("2026-11-02")).toBe(1);
  });
});

describe("slots", () => {
  it("weekly: the latest matching weekday on or before today, and the next one after", () => {
    expect(latestSlot(mondays, "2026-11-02")).toBe("2026-11-02");
    expect(latestSlot(mondays, "2026-11-04")).toBe("2026-11-02");
    expect(latestSlot(mondays, "2026-11-01")).toBe("2026-10-26");
    expect(slotAfter(mondays, "2026-11-02")).toBe("2026-11-09");
    expect(slotAfter(mondays, "2026-11-01")).toBe("2026-11-02");
    expect(latestSlot({ kind: "off" }, "2026-11-02")).toBeNull();
  });
});

describe("due computation", () => {
  const base = { enabled: true, scheduleSetAt: "2026-01-01T00:00:00Z", lastScheduledAt: null as string | null };

  it("daily: due once per Los Angeles day, across the spring change", () => {
    expect(isDue({ ...base, schedule: daily, now: tick("2026-03-08") })).toBe(true);
    expect(isDue({ ...base, schedule: daily, scheduleSetAt: "2026-03-01T00:00:00Z", lastScheduledAt: tick("2026-03-08").toISOString(), now: tick("2026-03-08") })).toBe(false);
    // A duplicate tick an hour later the same day finds nothing due.
    expect(isDue({ ...base, schedule: daily, scheduleSetAt: "2026-03-01T00:00:00Z", lastScheduledAt: tick("2026-03-08").toISOString(), now: new Date("2026-03-08T15:10:00Z") })).toBe(false);
    expect(isDue({ ...base, schedule: daily, scheduleSetAt: "2026-03-01T00:00:00Z", lastScheduledAt: tick("2026-03-08").toISOString(), now: tick("2026-03-09") })).toBe(true);
  });

  it("weekly: Monday after the fall change is due, the rest of the week is not", () => {
    const last = tick("2026-10-26").toISOString();
    expect(isDue({ ...base, schedule: mondays, lastScheduledAt: last, now: tick("2026-11-01") })).toBe(false); // Sunday, DST ends
    expect(isDue({ ...base, schedule: mondays, lastScheduledAt: last, now: tick("2026-11-02") })).toBe(true);
    expect(isDue({ ...base, schedule: mondays, lastScheduledAt: tick("2026-11-02").toISOString(), now: tick("2026-11-03") })).toBe(false);
  });

  it("a missed Monday tick catches up on Tuesday", () => {
    expect(isDue({ ...base, schedule: mondays, lastScheduledAt: tick("2026-10-26").toISOString(), now: tick("2026-11-03") })).toBe(true);
  });

  it("never back-fills a day before the schedule was set, and never runs when off or disabled", () => {
    // Set on Wednesday: last Monday is not run; next Monday is.
    const wed = { ...base, scheduleSetAt: "2026-11-04T18:00:00Z" };
    expect(isDue({ ...wed, schedule: mondays, now: tick("2026-11-05") })).toBe(false);
    expect(isDue({ ...wed, schedule: mondays, now: tick("2026-11-09") })).toBe(true);
    expect(isDue({ ...base, schedule: { kind: "off" }, now: tick("2026-11-09") })).toBe(false);
    expect(isDue({ ...base, enabled: false, schedule: daily, now: tick("2026-11-09") })).toBe(false);
  });

  it("next run date: today before the tick, tomorrow after it, the next slot when today is covered", () => {
    const before = new Date("2026-11-02T10:00:00Z"); // 02:00 PST Monday
    const after = new Date("2026-11-02T20:00:00Z"); // 12:00 PST Monday
    expect(nextRunDate({ ...base, schedule: mondays, now: before })).toBe("2026-11-02");
    expect(nextRunDate({ ...base, schedule: mondays, now: after })).toBe("2026-11-03");
    expect(nextRunDate({ ...base, schedule: mondays, lastScheduledAt: tick("2026-11-02").toISOString(), now: after })).toBe("2026-11-09");
    expect(nextRunDate({ ...base, schedule: daily, lastScheduledAt: tick("2026-03-07").toISOString(), now: new Date("2026-03-07T20:00:00Z") })).toBe("2026-03-08");
    expect(nextRunDate({ ...base, schedule: { kind: "off" }, now: after })).toBeNull();
  });

  it("reads settings rows", () => {
    expect(scheduleFromRow({ schedule: "weekly", weekday: 3 })).toEqual({ kind: "weekly", weekday: 3 });
    expect(scheduleFromRow({ schedule: "weekly", weekday: 9 })).toEqual({ kind: "off" });
    expect(scheduleFromRow({ schedule: "daily" })).toEqual({ kind: "daily" });
    expect(scheduleFromRow(null)).toBeNull();
  });
});
