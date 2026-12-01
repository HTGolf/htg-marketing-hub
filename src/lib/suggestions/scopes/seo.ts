/** The latest finished SEO site audit: score, category scores and the top issues with how many pages each affects. */
import { ruleFor } from "@/lib/seo/rules";
import { latestAuditSummary } from "@/lib/seo/store";
import { CATEGORY_LABELS, type AuditSummary, type Issue, type SiteResult } from "@/lib/seo/types";
import type { ScopeInput, SuggestionScope } from "../scope";

export const SEO_SCOPE_KEY = "latest";
const TOP_ISSUES = 15;
const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 } as const;

export interface SeoAuditForInput {
  site_url: string;
  score: number | null;
  summary: AuditSummary | null;
  issues: Issue[];
  site: SiteResult | null;
  started_at: string;
  finished_at: string | null;
}

/** Pure: the audit as a compact summary. Only the audit date and its findings, so a new run changes the hash. */
export function seoInput(audit: SeoAuditForInput): ScopeInput {
  const issues = [...audit.issues].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.points - a.points || b.count - a.count,
  );
  return {
    summary: {
      audited_on: (audit.finished_at ?? audit.started_at).slice(0, 10),
      site: audit.site_url,
      score_out_of_100: audit.score,
      pages_checked: audit.summary?.pagesChecked ?? null,
      issue_counts_by_severity: audit.summary?.counts ?? null,
      categories: (audit.summary?.categories ?? []).map((c) => ({
        category: CATEGORY_LABELS[c.category],
        score: c.score,
        weight_percent: c.weight,
      })),
      ai_crawlers_blocked: audit.site?.robots.aiCrawlers.filter((c) => c.blocked).map((c) => c.agent) ?? [],
      top_issues: issues.slice(0, TOP_ISSUES).map((i) => ({
        issue: i.title,
        severity: i.severity,
        category: CATEGORY_LABELS[i.category],
        pages_affected: i.count,
        points_lost: i.points,
        how_to_fix: ruleFor(i.code)?.fix ?? null,
      })),
      issues_total: issues.length,
    },
  };
}

export const seoScope: SuggestionScope = {
  about: "the online store's search visibility, from the latest site audit",
  guidance:
    "Suggest which audit findings to fix first for the most search benefit: critical issues and those affecting many pages before small ones, and quick wins in the Shopify theme or product content. Cite the issue, its page count and the category score it pulls down. Do not suggest anything the audit did not find.",
  normalizeKey(key) {
    return key === SEO_SCOPE_KEY ? key : null;
  },
  async buildInput(supabase) {
    const r = await latestAuditSummary(supabase);
    if (!r.ok || !r.data) return null;
    return seoInput({ ...r.data, issues: r.data.issues ?? [] });
  },
};
