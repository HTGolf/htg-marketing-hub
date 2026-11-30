import { describe, expect, it } from "vitest";
import { buildChangeSummary } from "./summary";

const ITEM = "8b5b2b8e-1d4f-4c3a-9e1a-2f0f8c5d7a11";

describe("buildChangeSummary", () => {
  it("lists every field of a new calendar entry", () => {
    const s = buildChangeSummary(
      "create_calendar_entry",
      { title: "Wedge week email", channel: "Email", start_date: "2026-12-14", status: "Planned", item_id: ITEM },
      { itemTitles: { [ITEM]: "Wedge launch" } },
    );
    expect(s.title).toBe("Add to the calendar");
    expect(s.target).toBe("Wedge week email");
    expect(s.lines).toEqual([
      { label: "Title", to: "Wedge week email" },
      { label: "Channel", to: "Email" },
      { label: "Start date", to: "Dec 14, 2026" },
      { label: "Status", to: "Planned" },
      { label: "Linked item", to: "Wedge launch" },
    ]);
  });

  it("shows old and new values for only the fields that change", () => {
    const current = { title: "Junior sets shoot", status: "Idea", shoot_date: "2026-12-13", shoot_location: null };
    const s = buildChangeSummary("update_item", { id: ITEM, status: "Planned", shoot_date: "2026-12-20", shoot_location: "Torrey Pines", title: "Junior sets shoot" }, { current });
    expect(s.target).toBe("Junior sets shoot");
    expect(s.lines).toEqual([
      { label: "Status", from: "Idea", to: "Planned" },
      { label: "Shoot date", from: "Dec 13, 2026", to: "Dec 20, 2026" },
      { label: "Shoot location", from: null, to: "Torrey Pines" },
    ]);
    expect(s.warning).toBeUndefined();
  });

  it("shows clearing a field as going to empty", () => {
    const s = buildChangeSummary("update_calendar_entry", { id: ITEM, end_date: null, notes: null }, {
      current: { title: "Black Friday", end_date: "2026-11-30", notes: "Hero offer" },
    });
    expect(s.lines).toEqual([
      { label: "End date", from: "Nov 30, 2026", to: null },
      { label: "Notes", from: "Hero offer", to: null },
    ]);
  });

  it("warns when nothing would change", () => {
    const s = buildChangeSummary("update_item", { id: ITEM, status: "Idea" }, { current: { title: "X", status: "Idea" } });
    expect(s.lines).toEqual([]);
    expect(s.warning).toMatch(/Nothing would change/);
  });

  it("warns that plan generation costs money and replaces existing sections", () => {
    const s = buildChangeSummary("generate_item_plan", { id: ITEM, sections: ["concept", "shot_list"], instruction: "More bunker play" }, {
      current: { title: "Wedge ad", concept: { hook: "x" }, shot_list: null },
    });
    expect(s.lines).toEqual([
      { label: "Sections", to: "Concept, Shot list" },
      { label: "Direction", to: "More bunker play" },
    ]);
    expect(s.warning).toMatch(/costs money/);
    expect(s.warning).toMatch(/Replaces the current Concept\./);
  });
});
