/**
 * Our store's audit next to a competitor's: category scores, the checks one site passes and the other fails,
 * schema types, and a few measured facts (pages with descriptions, image alt text, page speed). Pure: it only
 * reads two finished audits, so it is unit tested and costs nothing.
 */
import { ruleFor } from "./rules";
import { CATEGORY_LABELS, CATEGORY_ORDER, type AuditSummary, type Category, type Issue, type PageResult, type Severity, type SiteResult } from "./types";

export interface ComparableAudit {
  score: number | null;
  summary: AuditSummary | null;
  issues: Issue[];
  pages: PageResult[];
  site: SiteResult;
}

export type Better = "ours" | "theirs" | "same";

export interface CategoryCompare {
  category: Category;
  label: string;
  ours: number;
  theirs: number;
  better: Better;
}

export interface IssueGap {
  code: string;
  title: string;
  severity: Severity;
  category: Category;
  /** Pages (or addresses) affected on the site that has the problem. */
  count: number;
  /** Points it costs that site. */
  points: number;
  fix: string | null;
}

export interface FactRow {
  key: string;
  label: string;
  ours: string;
  theirs: string;
  better: Better;
}

export interface SiteFacts {
  pagesChecked: number;
  avgWords: number;
  pctDescription: number;
  pctTitleOk: number;
  pctSocial: number;
  pctAlt: number;
  avgMs: number;
  avgKb: number;
  schemaTypes: { type: string; pages: number }[];
  llmsTxt: boolean;
  sitemapUrls: number;
  aiCrawlersBlocked: string[];
  httpsRedirect: boolean;
}

export interface AuditComparison {
  ours: { score: number; facts: SiteFacts };
  theirs: { score: number; facts: SiteFacts };
  categories: CategoryCompare[];
  /** Problems on our store that the competitor doesn't have: the clearest "they do this right" list. */
  theyAvoid: IssueGap[];
  /** Problems they have that we don't. */
  weAvoid: IssueGap[];
  /** Structured data types on their pages that none of ours use. */
  schemaOnlyTheirs: string[];
  schemaOnlyOurs: string[];
  facts: FactRow[];
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
const SCHEMA_IGNORE = new Set(["WebPage", "WebSite", "ListItem", "Thing", "ImageObject", "SearchAction", "EntryPoint", "PropertyValue"]);

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Measured facts about one audit's pages. Only HTML pages that loaded count. */
export function siteFacts(a: ComparableAudit): SiteFacts {
  const pages = a.pages.filter((p) => p.html && p.status !== null && p.status < 400);
  const n = pages.length;
  const schema = new Map<string, number>();
  for (const p of pages) {
    for (const t of new Set(p.schemaTypes)) {
      if (!SCHEMA_IGNORE.has(t)) schema.set(t, (schema.get(t) ?? 0) + 1);
    }
  }
  const imagesTotal = pages.reduce((s, p) => s + p.imagesTotal, 0);
  const imagesMissing = pages.reduce((s, p) => s + p.imagesMissingAlt, 0);
  return {
    pagesChecked: a.summary?.pagesChecked ?? a.pages.length,
    avgWords: Math.round(avg(pages.map((p) => p.wordCount))),
    pctDescription: pct(pages.filter((p) => (p.description ?? "").trim().length > 0).length, n),
    pctTitleOk: pct(pages.filter((p) => p.title && p.title.length >= 30 && p.title.length <= 60).length, n),
    pctSocial: pct(pages.filter((p) => p.og.title && p.og.description && p.og.image).length, n),
    pctAlt: imagesTotal ? pct(imagesTotal - imagesMissing, imagesTotal) : 100,
    avgMs: Math.round(avg(pages.map((p) => p.timeMs))),
    avgKb: Math.round(avg(pages.map((p) => p.bytes)) / 1024),
    schemaTypes: [...schema.entries()].map(([type, count]) => ({ type, pages: count })).sort((x, y) => y.pages - x.pages || x.type.localeCompare(y.type)),
    llmsTxt: a.site.llmsTxt,
    sitemapUrls: a.site.sitemap.present ? a.site.sitemap.urls : 0,
    aiCrawlersBlocked: a.site.robots.aiCrawlers.filter((c) => c.blocked).map((c) => c.agent),
    httpsRedirect: a.site.httpsRedirect === "ok",
  };
}

function better(ours: number, theirs: number, higherIsBetter = true, tolerance = 0): Better {
  if (Math.abs(ours - theirs) <= tolerance) return "same";
  return (ours > theirs) === higherIsBetter ? "ours" : "theirs";
}

const yesNo = (b: boolean) => (b ? "Yes" : "No");

function factRows(o: SiteFacts, t: SiteFacts): FactRow[] {
  const row = (key: string, label: string, ov: number, tv: number, fmt: (v: number) => string, higher = true, tol = 0): FactRow => ({
    key,
    label,
    ours: fmt(ov),
    theirs: fmt(tv),
    better: better(ov, tv, higher, tol),
  });
  const percent = (v: number) => `${v}%`;
  return [
    row("description", "Pages with a meta description", o.pctDescription, t.pctDescription, percent, true, 2),
    row("title", "Titles the right length (30 to 60 characters)", o.pctTitleOk, t.pctTitleOk, percent, true, 2),
    row("social", "Pages with a full social preview", o.pctSocial, t.pctSocial, percent, true, 2),
    row("alt", "Images with alt text", o.pctAlt, t.pctAlt, percent, true, 2),
    row("words", "Words per page (average)", o.avgWords, t.avgWords, (v) => v.toLocaleString("en-US"), true, 25),
    row("speed", "Server response (average)", o.avgMs, t.avgMs, (v) => `${(v / 1000).toFixed(2)} s`, false, 100),
    row("weight", "Page size (average)", o.avgKb, t.avgKb, (v) => `${v.toLocaleString("en-US")} KB`, false, 50),
    row("schema", "Structured data types used", o.schemaTypes.length, t.schemaTypes.length, String),
    {
      key: "sitemap",
      label: "Sitemap",
      ours: o.sitemapUrls ? `${o.sitemapUrls.toLocaleString("en-US")} addresses` : "None",
      theirs: t.sitemapUrls ? `${t.sitemapUrls.toLocaleString("en-US")} addresses` : "None",
      // More addresses isn't better in itself; only having one at all is.
      better: Boolean(o.sitemapUrls) === Boolean(t.sitemapUrls) ? "same" : o.sitemapUrls ? "ours" : "theirs",
    },
    {
      key: "llms",
      label: "llms.txt guide for AI assistants",
      ours: yesNo(o.llmsTxt),
      theirs: yesNo(t.llmsTxt),
      better: o.llmsTxt === t.llmsTxt ? "same" : o.llmsTxt ? "ours" : "theirs",
    },
    {
      key: "ai",
      label: "AI crawlers blocked",
      ours: o.aiCrawlersBlocked.length ? o.aiCrawlersBlocked.join(", ") : "None",
      theirs: t.aiCrawlersBlocked.length ? t.aiCrawlersBlocked.join(", ") : "None",
      better: better(o.aiCrawlersBlocked.length, t.aiCrawlersBlocked.length, false),
    },
  ];
}

function gaps(have: Issue[], without: Issue[]): IssueGap[] {
  const theirCodes = new Set(without.filter((i) => !i.expected && i.points > 0).map((i) => i.code));
  return have
    .filter((i) => !i.expected && i.points > 0 && !theirCodes.has(i.code))
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.points - a.points || b.count - a.count)
    .map((i) => ({ code: i.code, title: i.title, severity: i.severity, category: i.category, count: i.count, points: i.points, fix: ruleFor(i.code)?.fix ?? null }));
}

export function compareAudits(ours: ComparableAudit, theirs: ComparableAudit): AuditComparison {
  const catScore = (a: ComparableAudit, c: Category) => a.summary?.categories.find((x) => x.category === c)?.score ?? 0;
  const categories = CATEGORY_ORDER.map((c) => {
    const o = catScore(ours, c);
    const t = catScore(theirs, c);
    return { category: c, label: CATEGORY_LABELS[c], ours: o, theirs: t, better: better(o, t) };
  });
  const of = siteFacts(ours);
  const tf = siteFacts(theirs);
  const ourTypes = new Set(of.schemaTypes.map((s) => s.type));
  const theirTypes = new Set(tf.schemaTypes.map((s) => s.type));
  return {
    ours: { score: ours.score ?? 0, facts: of },
    theirs: { score: theirs.score ?? 0, facts: tf },
    categories,
    theyAvoid: gaps(ours.issues, theirs.issues),
    weAvoid: gaps(theirs.issues, ours.issues),
    schemaOnlyTheirs: [...theirTypes].filter((t) => !ourTypes.has(t)),
    schemaOnlyOurs: [...ourTypes].filter((t) => !theirTypes.has(t)),
    facts: factRows(of, tf),
  };
}
