import { describe, expect, it } from "vitest";
import type { ServerSupabase } from "@/lib/supabase/server";
import { NO_AUDIT_NOTE, earlyReport, scheduledInput, seoAuditData } from "./scopes";
import { reportSchema } from "./tools";

/** Just enough of the client for latestAuditSummary: from().select().eq().order().limit(). */
function fakeDb(result: { data: unknown[] | null; error: { code?: string; message?: string } | null }) {
  const q = { select: () => q, eq: () => q, order: () => q, limit: async () => result };
  return { from: () => q } as unknown as ServerSupabase;
}

const audit = {
  id: "a1",
  status: "done",
  site_url: "https://shop.example",
  score: 72,
  summary: { score: 72, pagesChecked: 12, counts: { critical: 1, warning: 1, info: 0 }, categories: [{ category: "technical", score: 70, weight: 30 }] },
  issues: [
    { code: "x-info", severity: "info", category: "content", title: "Short titles", items: [], count: 2, points: 1 },
    { code: "x-crit", severity: "critical", category: "technical", title: "Pages blocked from search", items: [], count: 3, points: 9 },
  ],
  site: { robots: { aiCrawlers: [{ agent: "GPTBot", blocked: true }] } },
  started_at: "2026-11-30T10:00:00Z",
  finished_at: "2026-11-30T10:05:00Z",
};

describe("SEO agent input", () => {
  it("uses the suggestions scope's compact audit summary, critical issues first", async () => {
    const out = await seoAuditData(fakeDb({ data: [audit], error: null }));
    expect("data" in out).toBe(true);
    const s = (out as { data: { seo_audit: Record<string, unknown> } }).data.seo_audit;
    expect(s.audited_on).toBe("2026-11-30");
    expect(s.score_out_of_100).toBe(72);
    expect((s.top_issues as { issue: string }[])[0].issue).toBe("Pages blocked from search");
    expect(s.ai_crawlers_blocked).toEqual(["GPTBot"]);
  });

  it("without a finished audit: a plain note, and the scheduled run is skipped with it", async () => {
    const none = fakeDb({ data: [], error: null });
    expect(await seoAuditData(none)).toEqual({ note: NO_AUDIT_NOTE });
    const scheduled = await scheduledInput(none, "seo");
    expect(scheduled?.nothingNote).toBe(NO_AUDIT_NOTE);
    const missing = await seoAuditData(fakeDb({ data: null, error: { code: "PGRST205", message: "Could not find the table 'public.seo_audits'" } }));
    expect("note" in missing && missing.note).toMatch(/migration 0006/);
  });

  it("the early report is a valid report", () => {
    expect(reportSchema.safeParse(earlyReport(NO_AUDIT_NOTE)).success).toBe(true);
    expect(earlyReport(NO_AUDIT_NOTE).summary).toMatch(/^Run a site audit first/);
  });
});
