/** Shapes shared by the audit engine, the store and the UI. */
import type { StopCode } from "./storefront-messages";
import type { RedirectHop } from "./url-safety";

export type Severity = "critical" | "warning" | "info";
export type Category = "technical" | "content" | "links" | "structured" | "ai";

export const CATEGORY_LABELS: Record<Category, string> = {
  technical: "Technical",
  content: "On-page content",
  links: "Links",
  structured: "Structured data",
  ai: "AI search readiness",
};

/** Share of the overall score. Adds up to 100. */
export const CATEGORY_WEIGHTS: Record<Category, number> = {
  technical: 30,
  content: 25,
  links: 15,
  structured: 15,
  ai: 15,
};

export const CATEGORY_ORDER: Category[] = ["technical", "content", "links", "structured", "ai"];

export interface PageResult {
  url: string;
  finalUrl: string;
  fromSitemap: boolean;
  status: number | null;
  error: string | null;
  redirects: RedirectHop[];
  timeMs: number;
  bytes: number;
  html: boolean;
  title: string | null;
  titleCount: number;
  description: string | null;
  h1Count: number;
  headingSkips: string[];
  canonical: string | null;
  canonicalCount: number;
  noindex: boolean;
  nosnippet: boolean;
  imagesTotal: number;
  imagesMissingAlt: number;
  og: { title: boolean; description: boolean; image: boolean };
  twitterCard: boolean;
  schemaTypes: string[];
  jsonLdErrors: number;
  schemaProblems: string[];
  lang: string | null;
  viewport: boolean;
  hreflangCount: number;
  hreflangProblems: string[];
  wordCount: number;
  mixedContent: number;
  linksOut: number;
}

export type ProbeResult = "ok" | "missing" | "skipped" | "error";

export interface SiteResult {
  origin: string;
  robots: {
    present: boolean;
    status: number | null;
    blocksAll: boolean;
    sitemapsListed: number;
    aiCrawlers: { agent: string; owner: string; purpose: string; blocked: boolean }[];
  };
  sitemap: {
    present: boolean;
    url: string | null;
    isIndex: boolean;
    children: number;
    urls: number;
  };
  httpsRedirect: ProbeResult;
  www: { status: "ok" | "inconsistent" | "skipped" | "unreachable"; alternate: string | null };
  llmsTxt: boolean;
  /** "prelaunch" when the audit signed in past the storefront password. Missing on older runs. */
  storefront?: "open" | "prelaunch";
}

export interface IssueItem {
  url: string;
  note?: string;
}

export interface Issue {
  code: string;
  severity: Severity;
  category: Category;
  title: string;
  items: IssueItem[];
  /** Total affected; items may be capped. */
  count: number;
  /** Points taken off the category score. */
  points: number;
  /**
   * Pre-launch runs only: caused by the storefront password (robots.txt blocking everything, the sitemap not
   * being served, site-wide noindex). Shown as "Expected until launch" and takes no points.
   */
  expected?: boolean;
}

export interface CategoryScore {
  category: Category;
  score: number;
  weight: number;
}

export interface AuditSummary {
  score: number;
  categories: CategoryScore[];
  pagesChecked: number;
  counts: Record<Severity, number>;
  /** The run signed in past the storefront password (the store isn't launched yet). */
  prelaunch?: boolean;
  /** Issues marked "Expected until launch" (not in counts, no points). */
  expected?: number;
}

export interface LinkCheck {
  status: number | null;
  error: string | null;
}

export type AuditPhase = "site" | "pages" | "links" | "finalize";

export interface CrawlState {
  phase: AuditPhase;
  queue: { url: string; fromSitemap: boolean }[];
  seen: string[];
  pages: PageResult[];
  /** internal link target -> up to 5 pages linking to it */
  linkSources: Record<string, string[]>;
  linkQueue: string[];
  linkResults: Record<string, LinkCheck>;
  sitemapUrls: string[];
  robotsTxt: string | null;
  site: SiteResult | null;
  /**
   * The run signs in past the storefront password. Only this flag is saved: the password and the cookies are
   * never stored; each step signs in again in memory.
   */
  prelaunch?: boolean;
  /** Pre-launch with a robots.txt that blocks everything (the password's doing): crawl as if it allowed all. */
  ignoreRobots?: boolean;
  /** Set when the run must stop before auditing (password missing or rejected). Never saved. */
  stop?: StopCode;
}

export interface AuditRow {
  id: string;
  status: "running" | "done" | "failed";
  site_url: string;
  phase: AuditPhase | null;
  pages_done: number;
  pages_planned: number;
  score: number | null;
  summary: AuditSummary | null;
  issues: Issue[] | null;
  pages: PageResult[] | null;
  site: SiteResult | null;
  state: CrawlState | null;
  error: string | null;
  version: number;
  lease_until: string | null;
  started_at: string;
  finished_at: string | null;
  updated_at: string;
}
