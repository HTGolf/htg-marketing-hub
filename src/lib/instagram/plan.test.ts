import { describe, expect, it } from "vitest";
import { checkSlot, emptyWeeks, entriesByDay, moveKeepingTime, planEntry } from "./plan";

const post = (o: Partial<Parameters<typeof planEntry>[0]>) => ({ id: "p", status: "draft" as const, scheduledAt: null, plannedAt: null, publishedAt: null, ...o });

describe("planEntry", () => {
  it("puts drafts on their planned day, scheduled posts at their time, posted ones when they went out (Los Angeles)", () => {
    expect(planEntry(post({ plannedAt: "2026-12-10T17:00:00Z" }))).toMatchObject({ kind: "planned", date: "2026-12-10", time: "09:00" });
    expect(planEntry(post({ status: "scheduled", scheduledAt: "2026-12-11T03:30:00Z", plannedAt: "2026-12-01T17:00:00Z" }))).toMatchObject({
      kind: "scheduled",
      date: "2026-12-10",
      time: "19:30",
    });
    expect(planEntry(post({ status: "published", scheduledAt: "2026-12-02T17:00:00Z", publishedAt: "2026-12-02T17:01:00Z" }))).toMatchObject({ kind: "published", date: "2026-12-02" });
  });
  it("leaves unplanned drafts off the calendar", () => {
    expect(planEntry(post({}))).toBeNull();
  });
  it("groups by day in time order", () => {
    const m = entriesByDay([post({ id: "b", plannedAt: "2026-12-10T20:00:00Z" }), post({ id: "a", plannedAt: "2026-12-10T17:00:00Z" })]);
    expect(m.get("2026-12-10")?.map((e) => e.postId)).toEqual(["a", "b"]);
  });
});

describe("moveKeepingTime", () => {
  it("keeps the wall-clock time across daylight saving", () => {
    // 9:00 PST in winter moved into summer stays 9:00 (PDT).
    expect(moveKeepingTime("2026-12-10T17:00:00Z", "2027-06-10")?.toISOString()).toBe("2027-06-10T16:00:00.000Z");
  });
  it("refuses a time the clocks skip", () => {
    expect(moveKeepingTime("2026-12-10T10:30:00Z", "2027-03-14")).toBeNull(); // 2:30 am on spring-forward day
  });
});

describe("checkSlot", () => {
  const now = new Date("2026-12-07T20:00:00Z"); // Dec 7, 12:00 pm in Los Angeles
  it("lets a draft be planned for later today but not yesterday", () => {
    expect(checkSlot("2026-12-07", "08:00", "plan", now).ok).toBe(true);
    expect(checkSlot("2026-12-06", "09:00", "plan", now)).toEqual({ ok: false, error: "Choose today or a later day." });
  });
  it("needs a scheduled time in the future and within a year", () => {
    expect(checkSlot("2026-12-07", "08:00", "schedule", now)).toEqual({ ok: false, error: "Choose a time in the future." });
    expect(checkSlot("2026-12-07", "13:00", "schedule", now).ok).toBe(true);
    expect(checkSlot("2028-01-01", "09:00", "schedule", now)).toEqual({ ok: false, error: "Choose a time within the next year." });
  });
});

describe("emptyWeeks", () => {
  it("lists the weeks with nothing on them", () => {
    const m = entriesByDay([post({ plannedAt: "2026-12-10T17:00:00Z" }), post({ id: "x", plannedAt: "2026-12-23T17:00:00Z" })]);
    expect(emptyWeeks(m, "2026-12-07", 4)).toEqual(["2026-12-13", "2026-12-27"]);
  });
});
