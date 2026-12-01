/**
 * Keyword opportunities: plain rules over Search Console numbers and the latest audit, no AI. Pure, so it is unit
 * tested. Three kinds:
 *
 *   close_to_top  a query whose average position is about 4 to 20 with meaningful impressions: already on page
 *                 one or two, where a better title, description and page content can move it up.
 *   low_ctr       a query or page seen often whose click-through rate is well below what is typical for its
 *                 position (EXPECTED_CTR_BY_POSITION): the listing isn't earning the click.
 *   meta_issue    a page Google shows whose latest audit found a missing, duplicate, too long or too short title
 *                 or meta description.
 *
 * Each row says why it is listed and what would help. A row whose page is a product, collection, page or blog
 * post gets Fix actions (the same Fix panel as the fix list), with the query as the target keyword.
 */
import { FIXABLE_CODES, canFixField, resourceForUrl, type FixField, type ResourceRef } from "./fix-targets";
import type { GscPairRow, GscTopRow } from "./gsc-data";
import type { Issue } from "./types";

/**
 * Typical click-through rate by average position on Google, for organic results. A ROUGH RULE OF THUMB, not a
 * Google number: published click-through studies disagree widely, and rich results, ads, shopping units and
 * brand searches move these a lot. It is only used to spot listings far below the usual (see LOW_CTR_RATIO).
 * Index 0 is position 1, index 9 position 10; positions 11 to 20 use PAGE_TWO_CTR; beyond 20 the rule is off.
 */
export const EXPECTED_CTR_BY_POSITION = [0.28, 0.15, 0.1, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018] as const;
/** Positions 11 to 20 (page two): about one click in a hundred. Same rough rule of thumb. */
export const PAGE_TWO_CTR = 0.01;

/** The thresholds the rules use, in one place. Impressions are for the selected range. */
export const OPPORTUNITY_RULES = {
  /** close_to_top: average position from this… */
  closeMinPosition: 4,
  /** …to this (page two ends at about 20). */
  closeMaxPosition: 20,
  /** close_to_top: at least this many impressions, so it isn't noise. */
  closeMinImpressions: 50,
  /** low_ctr: at least this many impressions. */
  lowCtrMinImpressions: 100,
  /** low_ctr: listed when the CTR is below this share of the expected CTR for the position. */
  lowCtrRatio: 0.5,
  /** low_ctr: only within the first two pages, where the benchmark means something. */
  lowCtrMaxPosition: 20,
  /** meta_issue: a page with at least this many impressions. */
  metaMinImpressions: 1,
  /** At most this many rows, most impressions first. */
  maxRows: 40,
} as const;

export type OpportunityKind = "close_to_top" | "low_ctr" | "meta_issue";

export const OPPORTUNITY_LABELS: Record<OpportunityKind, string> = {
  close_to_top: "Close to the top",
  low_ctr: "Few clicks for its position",
  meta_issue: "Title or description problem",
};

export interface OpportunityFix {
  field: FixField;
  resource: ResourceRef;
}

export interface Opportunity {
  /** `${kind}|${query}|${page}` (plus `|${issueCode}` for meta_issue): stable for React keys and tests. */
  id: string;
  kind: OpportunityKind;
  /** What the numbers are for: one query (on its best page) or one page. */
  subject: "query" | "page";
  /** The search query: the target keyword for a Fix draft. Null for page rows. */
  query: string | null;
  /** The page as Google reports it (the live domain). Null when no page is known for a query. */
  page: string | null;
  /** The same page on the audited site's address (what the Fix panel and the fix list use). */
  pageUrl: string | null;
  /** "/products/tour-wedge"; null without a page. */
  path: string | null;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  /** low_ctr only: the rule-of-thumb CTR for the position. */
  expectedCtr: number | null;
  /** meta_issue only: the audit check behind it. */
  issueCode: string | null;
  /** Plain English: why it is listed. */
  why: string;
  /** Plain English: what would help. */
  help: string;
  /** Fields the Fix panel can change for this row (empty when the page isn't a Shopify product, collection, page or post). */
  fixes: OpportunityFix[];
}

/** The rule-of-thumb CTR for an average position, or null beyond page two. */
export function expectedCtr(position: number): number | null {
  if (!Number.isFinite(position) || position < 1) return null;
  const p = Math.round(position);
  if (p <= EXPECTED_CTR_BY_POSITION.length) return EXPECTED_CTR_BY_POSITION[p - 1];
  if (p <= 20) return PAGE_TWO_CTR;
  return null;
}

/**
 * A Search Console page address on the audited site: the same path on `origin` (query and fragment dropped).
 * Search Console reports the live domain while the audit may use the .myshopify.com address before launch;
 * Shopify handles are the same on both, so the path is what matters. Null for anything that isn't a web address.
 */
export function toAuditUrl(gscPage: string, origin: string): string | null {
  try {
    const u = new URL(gscPage);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${origin}${u.pathname}`;
  } catch {
    return null;
  }
}

const pathOf = (url: string) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
};

const pct = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
const pos = (n: number) => n.toFixed(1);
const count = (n: number) => Math.round(n).toLocaleString("en-US");

/** Fix actions for a page: only what the Fix panel can change on that kind of resource. */
function fixesFor(pageUrl: string | null, origin: string, fields: FixField[]): OpportunityFix[] {
  if (!pageUrl) return [];
  const resource = resourceForUrl(pageUrl, origin);
  if (!resource) return [];
  return fields.filter((f) => canFixField(resource.type, f)).map((field) => ({ field, resource }));
}

/** For each query, the page Google showed it with most (by impressions). */
export function bestPageByQuery(pairs: GscPairRow[]): Map<string, GscPairRow> {
  const best = new Map<string, GscPairRow>();
  for (const p of pairs) {
    const cur = best.get(p.query);
    if (!cur || p.impressions > cur.impressions) best.set(p.query, p);
  }
  return best;
}

/** Audit findings the Fix panel can act on (title and description checks), by path, from the latest audit. */
function metaIssuesByPath(issues: Issue[]): Map<string, { issue: Issue; note: string | null }[]> {
  const out = new Map<string, { issue: Issue; note: string | null }[]>();
  for (const issue of issues) {
    const field = FIXABLE_CODES[issue.code];
    if (!field || field === "image_alt" || issue.expected) continue;
    for (const item of issue.items) {
      const key = pathOf(item.url);
      const list = out.get(key) ?? [];
      list.push({ issue, note: item.note ?? null });
      out.set(key, list);
    }
  }
  return out;
}

export interface OpportunityInput {
  queries: GscTopRow[];
  pages: GscTopRow[];
  pairs: GscPairRow[];
  /** The latest finished audit's issues, or [] without one. */
  issues: Issue[];
  /** The audited site's origin (SEO_SITE_URL), for mapping pages to Shopify; null when the audit isn't set up. */
  origin: string | null;
}

export function buildOpportunities(input: OpportunityInput): Opportunity[] {
  const R = OPPORTUNITY_RULES;
  const origin = input.origin;
  const best = bestPageByQuery(input.pairs);
  const out: Opportunity[] = [];
  const seen = new Set<string>();
  const lowCtrPages = new Set<string>();

  const pageOf = (page: string | null) => {
    const pageUrl = page && origin ? toAuditUrl(page, origin) : null;
    return { page, pageUrl, path: page ? pathOf(page) : null };
  };
  const push = (o: Omit<Opportunity, "id">) => {
    const id = `${o.kind}|${o.query ?? ""}|${o.page ?? ""}${o.issueCode ? `|${o.issueCode}` : ""}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, ...o });
  };

  for (const q of input.queries) {
    const bp = best.get(q.key) ?? null;
    const where = pageOf(bp?.page ?? null);
    const on = where.path ? ` on ${where.path}` : "";
    const target = where.path ? where.path : "the page that should rank for it";

    // (a) Close to the top.
    if (q.position >= R.closeMinPosition && q.position <= R.closeMaxPosition && q.impressions >= R.closeMinImpressions) {
      const page2 = q.position > 10;
      push({
        kind: "close_to_top",
        subject: "query",
        query: q.key,
        ...where,
        clicks: q.clicks,
        impressions: q.impressions,
        ctr: q.ctr,
        position: q.position,
        expectedCtr: null,
        issueCode: null,
        why: `"${q.key}" shows${on} at position ${pos(q.position)} on average (${count(q.impressions)} impressions). ${
          page2 ? "That is page two of Google, where few people look" : "That is the lower half of page one"
        }; the top three results get most of the clicks.`,
        help: `Use "${q.key}" naturally in the SEO title and meta description of ${target}, and make sure the page answers it well: a clear heading, useful detail and links to it from related pages.`,
        fixes: fixesFor(where.pageUrl, origin ?? "", ["seo_title", "seo_description"]),
      });
    }

    // (b) Low CTR for a query.
    const exp = expectedCtr(q.position);
    if (exp != null && q.position <= R.lowCtrMaxPosition && q.impressions >= R.lowCtrMinImpressions && q.ctr < exp * R.lowCtrRatio) {
      if (where.path) lowCtrPages.add(where.path);
      push({
        kind: "low_ctr",
        subject: "query",
        query: q.key,
        ...where,
        clicks: q.clicks,
        impressions: q.impressions,
        ctr: q.ctr,
        position: q.position,
        expectedCtr: exp,
        issueCode: null,
        why: `"${q.key}" was seen ${count(q.impressions)} times${on} at position ${pos(q.position)} but clicked ${pct(q.ctr)} of the time; about ${pct(exp)} is typical there (a rough guide).`,
        help: `Rewrite the SEO title and meta description of ${target} so the listing matches what people searching "${q.key}" want and gives them a reason to click.`,
        fixes: fixesFor(where.pageUrl, origin ?? "", ["seo_title", "seo_description"]),
      });
    }
  }

  const metaByPath = metaIssuesByPath(input.issues);
  for (const p of input.pages) {
    const where = pageOf(p.key);
    // (b) Low CTR for a page (unless a query row already points at it for the same reason).
    const exp = expectedCtr(p.position);
    if (
      exp != null &&
      p.position <= R.lowCtrMaxPosition &&
      p.impressions >= R.lowCtrMinImpressions &&
      p.ctr < exp * R.lowCtrRatio &&
      !(where.path && lowCtrPages.has(where.path))
    ) {
      push({
        kind: "low_ctr",
        subject: "page",
        query: null,
        ...where,
        clicks: p.clicks,
        impressions: p.impressions,
        ctr: p.ctr,
        position: p.position,
        expectedCtr: exp,
        issueCode: null,
        why: `${where.path} was seen ${count(p.impressions)} times at position ${pos(p.position)} but clicked ${pct(p.ctr)} of the time; about ${pct(exp)} is typical there (a rough guide).`,
        help: `Rewrite this page's SEO title and meta description so they say clearly what the page offers and why it's worth a click.`,
        fixes: fixesFor(where.pageUrl, origin ?? "", ["seo_title", "seo_description"]),
      });
    }

    // (c) A page with impressions whose audit found a title or description problem.
    if (p.impressions >= R.metaMinImpressions && where.path) {
      for (const { issue, note } of metaByPath.get(where.path) ?? []) {
        const field = FIXABLE_CODES[issue.code];
        const what = field === "seo_title" ? "SEO title" : "meta description";
        push({
          kind: "meta_issue",
          subject: "page",
          query: null,
          ...where,
          clicks: p.clicks,
          impressions: p.impressions,
          ctr: p.ctr,
          position: p.position,
          expectedCtr: null,
          issueCode: issue.code,
          why: `Google showed ${where.path} ${count(p.impressions)} times, and the latest audit found: ${issue.title.toLowerCase()}${note ? ` (${note})` : ""}.`,
          help: `Give ${where.path} its own ${what} (${field === "seo_title" ? "about 50 to 60 characters" : "about 120 to 160 characters"}) that says what the page offers.`,
          fixes: fixesFor(where.pageUrl, origin ?? "", [field]),
        });
      }
    }
  }

  // Most impressions first; ties keep the order above.
  return out
    .map((o, i) => ({ o, i }))
    .sort((a, b) => b.o.impressions - a.o.impressions || a.i - b.i)
    .slice(0, R.maxRows)
    .map(({ o }) => o);
}
