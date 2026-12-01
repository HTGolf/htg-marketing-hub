import { describe, expect, it } from "vitest";
import { hashInput } from "./hash";
import { calendarInput } from "./scopes/calendar";
import { itemInput } from "./scopes/item";
import { seoInput } from "./scopes/seo";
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

  it("seo: score, category scores and top issues with counts, most severe first", () => {
    const issue = (code: string, severity: "critical" | "warning" | "info", count: number, points: number) => ({
      code, severity, category: "content" as const, title: code, items: [{ url: "https://shop.example/a" }], count, points,
    });
    const audit = {
      site_url: "https://shop.example",
      score: 71,
      summary: {
        score: 71,
        pagesChecked: 12,
        counts: { critical: 1, warning: 1, info: 1 },
        categories: [{ category: "technical" as const, score: 80, weight: 30 }],
      },
      issues: [issue("img_alt", "info", 9, 2), issue("missing_title", "critical", 3, 20), issue("long_title", "warning", 4, 6)],
      site: null,
      started_at: "2026-11-30T10:00:00Z",
      finished_at: "2026-11-30T10:02:00Z",
    };
    const { summary } = seoInput(audit);
    expect(summary.score_out_of_100).toBe(71);
    expect(summary.audited_on).toBe("2026-11-30");
    expect(summary.categories).toEqual([{ category: "Technical", score: 80, weight_percent: 30 }]);
    const top = summary.top_issues as { issue: string; pages_affected: number }[];
    expect(top.map((t) => t.issue)).toEqual(["missing_title", "long_title", "img_alt"]);
    expect(top[0].pages_affected).toBe(3);
    // Same findings give the same hash; a new run (another date) does not.
    expect(hashInput(seoInput({ ...audit, issues: [...audit.issues].reverse() }).summary)).toBe(hashInput(summary));
    expect(hashInput(seoInput({ ...audit, finished_at: "2026-12-01T10:00:00Z" }).summary)).not.toBe(hashInput(summary));
  });

  it("seo: a pre-launch audit says so and keeps password-caused findings out of the top issues", () => {
    const base = {
      site_url: "https://shop.example",
      score: 90,
      summary: { score: 90, pagesChecked: 5, counts: { critical: 0, warning: 1, info: 0 }, categories: [], prelaunch: true, expected: 1 },
      issues: [
        { code: "robots_blocks_all", severity: "critical" as const, category: "technical" as const, title: "robots.txt blocks everything", items: [], count: 1, points: 0, expected: true },
        { code: "title_length", severity: "warning" as const, category: "content" as const, title: "Titles too long", items: [], count: 2, points: 5 },
      ],
      site: null,
      started_at: "2026-11-30T10:00:00Z",
      finished_at: "2026-11-30T10:02:00Z",
    };
    const { summary } = seoInput(base);
    expect(summary.pre_launch).toMatch(/storefront password/);
    expect(summary.expected_until_launch).toEqual(["robots.txt blocks everything"]);
    expect((summary.top_issues as { issue: string }[]).map((t) => t.issue)).toEqual(["Titles too long"]);
    // A launched store's summary has no pre-launch keys at all (so its hash is unchanged).
    const launched = seoInput({ ...base, summary: { ...base.summary, prelaunch: undefined }, issues: [base.issues[1]] }).summary;
    expect("pre_launch" in launched || "expected_until_launch" in launched).toBe(false);
  });
});
