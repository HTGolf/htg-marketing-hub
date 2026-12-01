import { describe, expect, it } from "vitest";
import { hashInput } from "./hash";
import { calendarInput } from "./scopes/calendar";
import { itemInput } from "./scopes/item";
import type { MarketingItem } from "@/lib/types";
import type { CalendarEntryRow } from "@/lib/calendar";

const item: MarketingItem = {
  id: "8b5b2b8e-1d4f-4c3a-9e1a-2f0f8c5d7a11",
  title: "Wedge film",
  category: "Commercial",
  product_line: "Wedges",
  idea: "Harry on the practice green.",
  status: "Idea",
  shoot_date: null,
  shoot_location: null,
  deliverables: null,
  brief: { goal: "More fittings" },
  concept: null,
  locations: null,
  shot_list: null,
  brand_check: null,
  created_by: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

describe("scope inputs", () => {
  it("item: only real changes change the hash", () => {
    const h = hashInput(itemInput(item).summary);
    expect(hashInput(itemInput({ ...item, updated_at: "2026-11-30T00:00:00Z" }).summary)).toBe(h);
    expect(hashInput(itemInput({ ...item, status: "Planned" }).summary)).not.toBe(h);
    expect(hashInput(itemInput({ ...item, brief: { goal: "More fittings", audience: "Parents" } }).summary)).not.toBe(h);
    expect(itemInput(item).itemId).toBe(item.id);
  });

  it("calendar: lists what is planned, empty weeks and quiet channels", () => {
    const entries: CalendarEntryRow[] = [
      { id: "e1", title: "Wedge week email", channel: "Email", start_date: "2026-12-03", end_date: null, status: "Planned", notes: null, item_id: null },
      { id: "e2", title: "Old ad", channel: "Social ads", start_date: "2026-11-10", end_date: "2026-11-20", status: "Done", notes: null, item_id: null },
    ];
    const { summary } = calendarInput(entries, [{ id: "i1", title: "Junior shoot", shoot_date: "2026-12-20" }], "2026-12-01");
    expect(summary.planned_total).toBe(2);
    expect((summary.empty_weeks as string[]).length).toBe(6);
    expect(summary.channels_with_nothing_planned).toContain("Social ads");
    expect(summary.channels_with_nothing_planned).not.toContain("Email");
    expect(summary.last_4_weeks_by_channel).toEqual({ "Social ads": 1 });
    // Same data in another order gives the same hash.
    const again = calendarInput([...entries].reverse(), [{ id: "i1", title: "Junior shoot", shoot_date: "2026-12-20" }], "2026-12-01");
    expect(hashInput(again.summary)).toBe(hashInput(summary));
  });
});
