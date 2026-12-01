import { describe, expect, it } from "vitest";
import {
  addDays,
  daysInMonth,
  entryToItem,
  isLeapYear,
  isMissingTableError,
  isValidIsoDate,
  itemsByDay,
  itemsByStartDay,
  layoutWeek,
  monthGrid,
  monthKey,
  monthLabel,
  parseMonthParam,
  shiftMonth,
  instagramToItems,
  shootsToItems,
  spanDays,
  upNext,
  weekdayOf,
  type CalItem,
} from "./calendar";
import { calendarEntrySchema } from "./calendar-schema";

const item = (key: string, start: string, end = start, title = key): CalItem => ({
  key,
  kind: "entry",
  title,
  channel: "Email",
  start,
  end,
});

describe("month boundaries and leap years", () => {
  it("knows leap years and month lengths", () => {
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2100)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2026, 11)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it("validates real calendar dates", () => {
    expect(isValidIsoDate("2028-02-29")).toBe(true);
    expect(isValidIsoDate("2027-02-29")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("2026-4-01")).toBe(false);
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("shifts months across years and parses the URL param", () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftMonth({ year: 2026, month: 1 }, -13)).toEqual({ year: 2024, month: 12 });
    expect(parseMonthParam("2026-12", "2026-11-30")).toEqual({ year: 2026, month: 12 });
    expect(parseMonthParam("2026-13", "2026-11-30")).toEqual({ year: 2026, month: 11 });
    expect(parseMonthParam("nonsense", "2026-11-30")).toEqual({ year: 2026, month: 11 });
    expect(parseMonthParam(undefined, "2026-11-30")).toEqual({ year: 2026, month: 11 });
    expect(monthKey({ year: 2026, month: 3 })).toBe("2026-03");
    expect(monthLabel({ year: 2026, month: 12 })).toBe("December 2026");
  });
});

describe("monthGrid", () => {
  it("is Sunday-first and covers the whole month", () => {
    const weeks = monthGrid({ year: 2026, month: 12 }); // Dec 1 2026 is a Tuesday
    expect(weekdayOf("2026-12-01")).toBe(2);
    expect(weeks[0][0]).toBe("2026-11-29");
    expect(weeks[0][2]).toBe("2026-12-01");
    expect(weeks.at(-1)?.at(-1)).toBe("2027-01-02");
    expect(weeks.every((w) => w.length === 7 && weekdayOf(w[0]) === 0)).toBe(true);
    expect(weeks.flat()).toContain("2026-12-31");
  });

  it("has 4 weeks for a Sunday-starting 28-day February", () => {
    const weeks = monthGrid({ year: 2026, month: 2 }); // Feb 1 2026 is a Sunday
    expect(weeks).toHaveLength(4);
    expect(weeks[0][0]).toBe("2026-02-01");
    expect(weeks[3][6]).toBe("2026-02-28");
  });

  it("handles leap-year February", () => {
    const weeks = monthGrid({ year: 2028, month: 2 });
    expect(weeks.flat()).toContain("2028-02-29");
    expect(weeks.flat()).not.toContain("2028-02-30");
  });

  it("needs 6 weeks when a 31-day month starts late in the week", () => {
    const weeks = monthGrid({ year: 2026, month: 8 }); // Aug 1 2026 is a Saturday
    expect(weeks).toHaveLength(6);
  });
});

describe("multi-day spans", () => {
  it("counts days inclusively", () => {
    expect(spanDays(item("a", "2026-12-05"))).toBe(1);
    expect(spanDays(item("a", "2026-12-05", "2026-12-08"))).toBe(4);
    expect(spanDays(item("a", "2026-12-30", "2027-01-02"))).toBe(4);
  });

  it("clips a span that crosses a week boundary and marks the continuation", () => {
    const [w1, w2] = monthGrid({ year: 2026, month: 12 }).slice(0, 2);
    const trip = item("trip", "2026-12-03", "2026-12-08"); // Thu to Tue
    const first = layoutWeek(w1, [trip]);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ colStart: 5, colEnd: 7, continuesBefore: false, continuesAfter: true });
    const second = layoutWeek(w2, [trip]);
    expect(second[0]).toMatchObject({ colStart: 1, colEnd: 3, continuesBefore: true, continuesAfter: false });
  });

  it("spans three weeks and omits weeks it does not touch", () => {
    const weeks = monthGrid({ year: 2026, month: 12 });
    const long = item("long", "2026-12-02", "2026-12-17");
    expect(layoutWeek(weeks[0], [long])[0]).toMatchObject({ colStart: 4, colEnd: 7 });
    expect(layoutWeek(weeks[1], [long])[0]).toMatchObject({ colStart: 1, colEnd: 7, continuesBefore: true, continuesAfter: true });
    expect(layoutWeek(weeks[2], [long])[0]).toMatchObject({ colStart: 1, colEnd: 5, continuesAfter: false });
    expect(layoutWeek(weeks[3], [long])).toHaveLength(0);
  });

  it("stacks overlapping items into separate lanes and reuses free lanes", () => {
    const week = monthGrid({ year: 2026, month: 12 })[1]; // Dec 6-12
    const bars = layoutWeek(week, [
      item("a", "2026-12-07", "2026-12-09"),
      item("b", "2026-12-08", "2026-12-10"),
      item("c", "2026-12-10", "2026-12-11"),
    ]);
    const lane = Object.fromEntries(bars.map((b) => [b.item.key, b.lane]));
    expect(lane).toEqual({ a: 0, b: 1, c: 0 });
  });

  it("lists a multi-day item on every day it covers, clipped to the range", () => {
    const days = itemsByDay([item("x", "2026-11-29", "2026-12-02")], "2026-12-01", "2026-12-31");
    expect([...days.keys()]).toEqual(["2026-12-01", "2026-12-02"]);
  });

  it("lists a multi-day item once in the agenda, on its first visible day", () => {
    const m = itemsByStartDay(
      [item("x", "2026-11-29", "2026-12-02"), item("y", "2026-12-05", "2026-12-07"), item("z", "2027-01-05")],
      "2026-12-01",
      "2026-12-31",
    );
    expect([...m.keys()]).toEqual(["2026-12-01", "2026-12-05"]);
  });

  it("falls back to a single day when the end date is empty or invalid", () => {
    const row = { id: "1", title: "t", channel: "Email" as const, start_date: "2026-12-05", end_date: null, status: "Planned" as const, notes: null, item_id: null };
    expect(entryToItem(row).end).toBe("2026-12-05");
    expect(entryToItem({ ...row, end_date: "2026-12-01" }).end).toBe("2026-12-05");
  });
});

describe("derived shoots and up next", () => {
  it("derives shoot entries from items with a shoot date only", () => {
    const shoots = shootsToItems([
      { id: "a", title: "Hero film", shoot_date: "2026-12-13" },
      { id: "b", title: "No date", shoot_date: null },
    ]);
    expect(shoots).toHaveLength(1);
    expect(shoots[0]).toMatchObject({ kind: "shoot", channel: "Shoot", start: "2026-12-13", itemId: "a" });
  });

  it("returns the next five dated things, soonest first, skipping the past and finished entries", () => {
    const list: CalItem[] = [
      item("past", "2026-11-01", "2026-11-02"),
      { ...item("done", "2026-12-01"), status: "Done" },
      item("ongoing", "2026-11-25", "2026-12-04"),
      ...shootsToItems([{ id: "s", title: "Shoot", shoot_date: "2026-12-03" }]),
      item("d1", "2026-12-05"),
      item("d2", "2026-12-06"),
      item("d3", "2026-12-07"),
      item("d4", "2026-12-08"),
    ];
    expect(upNext(list, "2026-11-30", 5).map((i) => i.key)).toEqual(["ongoing", "shoot:s", "d1", "d2", "d3"]);
  });
});

describe("entry schema", () => {
  const ok = { title: "  Spring push ", channel: "Email", start_date: "2026-12-05", end_date: "", status: "Planned", notes: "", item_id: "" };
  it("trims and normalises blanks to null", () => {
    const r = calendarEntrySchema.parse(ok);
    expect(r).toMatchObject({ title: "Spring push", end_date: null, notes: null, item_id: null });
  });
  it("rejects bad input", () => {
    expect(calendarEntrySchema.safeParse({ ...ok, title: "   " }).success).toBe(false);
    expect(calendarEntrySchema.safeParse({ ...ok, channel: "Radio" }).success).toBe(false);
    expect(calendarEntrySchema.safeParse({ ...ok, start_date: "2027-02-29" }).success).toBe(false);
    const r = calendarEntrySchema.safeParse({ ...ok, end_date: "2026-12-01" });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path[0]).toBe("end_date");
    expect(calendarEntrySchema.safeParse({ ...ok, end_date: "2026-12-05" }).success).toBe(true);
    expect(calendarEntrySchema.safeParse({ ...ok, item_id: "nope" }).success).toBe(false);
  });
});

describe("missing table detection", () => {
  it("recognises the PostgREST and Postgres errors", () => {
    expect(isMissingTableError({ code: "PGRST205" })).toBe(true);
    expect(isMissingTableError({ code: "42P01" })).toBe(true);
    expect(isMissingTableError({ message: "Could not find the table 'public.calendar_entries' in the schema cache" })).toBe(true);
    expect(isMissingTableError({ code: "23505", message: "duplicate" })).toBe(false);
    expect(isMissingTableError(null)).toBe(false);
  });
});

describe("instagram posts on the calendar", () => {
  it("places each post on its Los Angeles date under Organic social", () => {
    const [late, live] = instagramToItems([
      { id: "a", caption: "Late night drop of the new wedges for the whole team to see", status: "scheduled", at: "2026-12-03T06:30:00Z" },
      { id: "b", caption: "", status: "published", at: "2026-12-03T18:00:00Z" },
    ]);
    // 06:30 UTC is 22:30 the evening before in Los Angeles.
    expect(late).toMatchObject({ key: "instagram:a", kind: "instagram", channel: "Organic social", start: "2026-12-02", end: "2026-12-02", status: "Planned", postId: "a" });
    expect(late.title).toBe("Instagram: Late night drop of the new wedges for…");
    expect(live).toMatchObject({ start: "2026-12-03", status: "Live", title: "Instagram: post" });
  });
});
