import { describe, expect, it } from "vitest";
import { checkEveryMinutes, formatTeamDateTime, goesOutNote, nextDailyCheck, utcToZoned, zonedToUtc } from "./time";

describe("Los Angeles wall clock <-> UTC", () => {
  it("converts in winter and summer", () => {
    expect(zonedToUtc("2026-12-02", "09:30")?.toISOString()).toBe("2026-12-02T17:30:00.000Z");
    expect(zonedToUtc("2026-07-04", "09:30")?.toISOString()).toBe("2026-07-04T16:30:00.000Z");
    expect(utcToZoned("2026-12-02T17:30:00.000Z")).toEqual({ date: "2026-12-02", time: "09:30" });
  });

  it("handles the daylight saving changes", () => {
    // 2026-03-08: 02:00 to 02:59 does not exist.
    expect(zonedToUtc("2026-03-08", "02:30")).toBeNull();
    expect(zonedToUtc("2026-03-08", "03:00")?.toISOString()).toBe("2026-03-08T10:00:00.000Z");
    // 2026-11-01: 01:00 to 01:59 happens twice; the first (PDT) wins.
    expect(zonedToUtc("2026-11-01", "01:30")?.toISOString()).toBe("2026-11-01T08:30:00.000Z");
    expect(zonedToUtc("2026-11-01", "23:59")?.toISOString()).toBe("2026-11-02T07:59:00.000Z");
  });

  it("refuses malformed or impossible input", () => {
    expect(zonedToUtc("2027-02-29", "10:00")).toBeNull();
    expect(zonedToUtc("2026-12-02", "24:00")).toBeNull();
    expect(zonedToUtc("12/02/2026", "10:00")).toBeNull();
  });

  it("formats with the zone name", () => {
    expect(formatTeamDateTime("2026-12-02T17:30:00Z")).toBe("Wed, Dec 2, 9:30 AM PST");
  });
});

describe("when a scheduled post goes out", () => {
  it("is the next 16:00 UTC tick at or after the time", () => {
    expect(nextDailyCheck(new Date("2026-12-02T15:00:00Z")).toISOString()).toBe("2026-12-02T16:00:00.000Z");
    expect(nextDailyCheck(new Date("2026-12-02T16:00:00Z")).toISOString()).toBe("2026-12-02T16:00:00.000Z");
    expect(nextDailyCheck(new Date("2026-12-02T16:01:00Z")).toISOString()).toBe("2026-12-03T16:00:00.000Z");
  });

  it("says so in local time, or promises minutes with a frequent trigger", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(goesOutNote(new Date("2026-12-02T17:30:00Z"), null, now)).toBe(
      "Goes out at the next daily check after that: Thu, Dec 3, 8:00 AM PST (it can run up to 9:00 AM).",
    );
    expect(goesOutNote(new Date("2026-12-02T17:30:00Z"), 10, now)).toMatch(/within about 10 minutes of Wed, Dec 2, 9:30 AM PST/);
    expect(checkEveryMinutes({ INSTAGRAM_CHECK_EVERY_MINUTES: "15" })).toBe(15);
    expect(checkEveryMinutes({ INSTAGRAM_CHECK_EVERY_MINUTES: "soon" })).toBeNull();
    expect(checkEveryMinutes({})).toBeNull();
  });
});

describe("vercel.json", () => {
  it("has the daily Instagram cron at the hour the pages promise", async () => {
    const fs = await import("node:fs");
    const config = JSON.parse(fs.readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8")) as { crons: { path: string; schedule: string }[] };
    const { INSTAGRAM_CRON_SCHEDULE, INSTAGRAM_CRON_HOUR_UTC } = await import("./time");
    expect(config.crons).toContainEqual({ path: "/api/cron/instagram", schedule: INSTAGRAM_CRON_SCHEDULE });
    expect(INSTAGRAM_CRON_SCHEDULE).toBe(`0 ${INSTAGRAM_CRON_HOUR_UTC} * * *`);
  });
});
