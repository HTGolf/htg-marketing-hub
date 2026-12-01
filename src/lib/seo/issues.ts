/** Turns page and site results into issues, and issues into a transparent 0 to 100 score. Pure. */
import { RULES, SEVERITY_POINTS, type Rule, type RuleCode } from "./rules";
import {
  CATEGORY_ORDER,
  CATEGORY_WEIGHTS,
  type AuditSummary,
  type CategoryScore,
  type Issue,
  type IssueItem,
  type LinkCheck,
  type PageResult,
  type Severity,
  type SiteResult,
} from "./types";

export const MAX_ITEMS = 50;
export const TITLE_RANGE = [30, 60] as const;
export const DESCRIPTION_RANGE = [70, 160] as const;
export const THIN_WORDS = 200;
export const SLOW_MS = 1500;
export const HEAVY_BYTES = 600 * 1024;

export interface IssueInput {
  /** The run signed in past the storefront password: password-caused findings are expected until launch. */
  prelaunch?: boolean;
  site: SiteResult;
  pages: PageResult[];
  linkResults: Record<string, LinkCheck>;
  linkSources: Record<string, string[]>;
  sitemapUrls: string[];
}

const ok200 = (p: PageResult) => p.status !== null && p.status >= 200 && p.status < 300 && p.html;
const isBroken = (status: number | null, error: string | null, refused = false) =>
  !refused && (status === null ? Boolean(error) : status >= 400);
const isProductPath = (url: string) => /\/products\/[^/]+\/?$/.test(new URL(url).pathname);
const isCollectionPath = (url: string) => /\/collections\/[^/]+\/?$/.test(new URL(url).pathname);
const isHome = (p: PageResult, origin: string) => p.finalUrl.replace(/\/$/, "") === origin;

/** Penalty for one issue. Page issues scale with the share of pages affected (40% to 100% of the points). */
export function issuePoints(rule: Rule, affected: number, pagesChecked: number): number {
  const base = rule.points ?? SEVERITY_POINTS[rule.severity];
  if (rule.site || pagesChecked === 0) return base;
  const share = Math.min(1, affected / pagesChecked);
  return Math.round(base * (0.4 + 0.6 * share) * 10) / 10;
}

export function buildIssues(input: IssueInput): Issue[] {
  const { site, pages, linkResults, linkSources } = input;
  // A redirect can land on a page that was also crawled directly: judge each final page once.
  const seenFinal = new Set<string>();
  const good = pages.filter(ok200).filter((p) => {
    const key = p.finalUrl.replace(/\/$/, "");
    if (seenFinal.has(key)) return false;
    seenFinal.add(key);
    return true;
  });
  // Behind the password, noindex on every page is the password's doing (expected until launch), so the content
  // checks still judge those pages as if they were indexable. Noindex on only some pages is the store's own choice.
  const sitewideNoindex = Boolean(input.prelaunch) && good.length > 0 && good.every((p) => p.noindex);
  const indexable = sitewideNoindex ? good : good.filter((p) => !p.noindex);
  const checked = Math.max(1, pages.length);
  const issues: Issue[] = [];

  const add = (code: RuleCode, items: IssueItem[], count = items.length) => {
    if (!count) return;
    const rule: Rule = RULES[code];
    issues.push({
      code,
      severity: rule.severity,
      category: rule.category,
      title: rule.title,
      items: items.slice(0, MAX_ITEMS),
      count,
      points: issuePoints(rule, count, checked),
    });
  };
  const pageItems = (list: PageResult[], note?: (p: PageResult) => string | undefined) =>
    list.map((p) => ({ url: p.finalUrl || p.url, ...(note?.(p) ? { note: note(p) } : {}) }));

  // ---------------------------------------------------------------- technical
  add(
    "page_error",
    pageItems(pages.filter((p) => isBroken(p.status, p.error)), (p) => (p.status ? `Status ${p.status}` : (p.error ?? undefined))),
  );
  add(
    "redirect_chain",
    pages.filter((p) => p.redirects.length >= 2).map((p) => ({ url: p.url, note: `${p.redirects.length} redirects to ${p.finalUrl}` })),
  );
  add(
    "offsite_redirect",
    pages.filter((p) => p.error?.startsWith("Not followed") && p.redirects.length).map((p) => ({ url: p.url, note: p.error ?? undefined })),
  );
  add(
    "sitemap_redirects",
    pages.filter((p) => p.fromSitemap && p.redirects.length === 1).map((p) => ({ url: p.url, note: `Redirects to ${p.finalUrl}` })),
  );
  const home = good.find((p) => isHome(p, site.origin));
  if (home?.noindex) add("home_noindex", [{ url: home.finalUrl }]);
  add("noindex", pageItems(good.filter((p) => p.noindex && p !== home)));
  add("canonical_missing", pageItems(indexable.filter((p) => !p.canonical)));
  add("canonical_multiple", pageItems(good.filter((p) => p.canonicalCount > 1), (p) => `${p.canonicalCount} canonical tags`));
  add(
    "canonical_elsewhere",
    pageItems(
      indexable.filter((p) => p.canonical && !sameDoc(p.canonical, p.finalUrl)),
      (p) => `Points to ${p.canonical}`,
    ),
  );
  add("no_viewport", pageItems(good.filter((p) => !p.viewport)));
  add("no_lang", pageItems(good.filter((p) => !p.lang)));
  add("hreflang", pageItems(good.filter((p) => p.hreflangProblems.length), (p) => p.hreflangProblems.join("; ")));
  add("mixed_content", pageItems(good.filter((p) => p.mixedContent > 0), (p) => `${p.mixedContent} insecure file(s)`));
  add("slow_page", pageItems(good.filter((p) => p.timeMs > SLOW_MS), (p) => `${(p.timeMs / 1000).toFixed(1)} s`));
  add("heavy_page", pageItems(good.filter((p) => p.bytes > HEAVY_BYTES), (p) => `${Math.round(p.bytes / 1024)} KB`));

  if (!site.robots.present) add("robots_missing", [{ url: `${site.origin}/robots.txt` }]);
  if (site.robots.blocksAll) add("robots_blocks_all", [{ url: `${site.origin}/robots.txt` }]);
  if (!site.sitemap.present) add("sitemap_missing", [{ url: `${site.origin}/sitemap.xml` }]);
  const sitemapSet = new Set(input.sitemapUrls);
  const badSitemap: IssueItem[] = [];
  for (const p of pages) if (p.fromSitemap && isBroken(p.status, p.error)) badSitemap.push({ url: p.url, note: p.status ? `Status ${p.status}` : (p.error ?? "") });
  for (const [url, r] of Object.entries(linkResults)) {
    if (sitemapSet.has(url) && isBroken(r.status, r.error)) badSitemap.push({ url, note: r.status ? `Status ${r.status}` : (r.error ?? "") });
  }
  add("sitemap_bad_urls", badSitemap);
  if (site.httpsRedirect === "missing") add("https_redirect_missing", [{ url: site.origin.replace(/^https:/, "http:") }]);
  if (site.www.status === "inconsistent" && site.www.alternate) add("www_inconsistent", [{ url: site.www.alternate, note: "Shows the site instead of redirecting" }]);

  // ---------------------------------------------------------------- content
  add("title_missing", pageItems(indexable.filter((p) => !p.title)));
  add(
    "title_length",
    pageItems(
      indexable.filter((p) => p.title && (p.title.length < TITLE_RANGE[0] || p.title.length > TITLE_RANGE[1])),
      (p) => `${p.title!.length} characters: "${p.title}"`,
    ),
  );
  add("title_duplicate", duplicates(indexable, (p) => p.title));
  add("description_missing", pageItems(indexable.filter((p) => !p.description)));
  add(
    "description_length",
    pageItems(
      indexable.filter((p) => p.description && (p.description.length < DESCRIPTION_RANGE[0] || p.description.length > DESCRIPTION_RANGE[1])),
      (p) => `${p.description!.length} characters`,
    ),
  );
  add("description_duplicate", duplicates(indexable, (p) => p.description));
  add("h1_missing", pageItems(indexable.filter((p) => p.h1Count === 0)));
  add("h1_multiple", pageItems(indexable.filter((p) => p.h1Count > 1), (p) => `${p.h1Count} H1 headings`));
  add("heading_order", pageItems(indexable.filter((p) => p.headingSkips.length), (p) => p.headingSkips.join(", ")));
  add(
    "images_missing_alt",
    pageItems(good.filter((p) => p.imagesMissingAlt > 0), (p) => `${p.imagesMissingAlt} of ${p.imagesTotal} images`),
  );
  add("thin_content", pageItems(indexable.filter((p) => p.wordCount < THIN_WORDS), (p) => `${p.wordCount} words`));

  // ---------------------------------------------------------------- links
  const statusOf = new Map<string, { status: number | null; error: string | null; redirected: boolean }>();
  for (const p of pages) statusOf.set(p.url, { status: p.status, error: p.error, redirected: p.redirects.length > 0 });
  for (const [url, r] of Object.entries(linkResults)) if (!statusOf.has(url)) statusOf.set(url, { ...r, redirected: false });
  const broken: IssueItem[] = [];
  const redirecting: IssueItem[] = [];
  for (const [target, sources] of Object.entries(linkSources)) {
    const s = statusOf.get(target);
    if (!s) continue;
    const from = `Linked from ${sources.slice(0, 3).map(shortPath).join(", ")}${sources.length > 3 ? " and more" : ""}`;
    if (isBroken(s.status, s.error)) broken.push({ url: target, note: `${s.status ? `Status ${s.status}` : s.error}. ${from}` });
    else if (s.redirected) redirecting.push({ url: target, note: from });
  }
  add("broken_links", broken);
  add("links_redirect", redirecting);

  // ---------------------------------------------------------------- structured data
  add("jsonld_invalid", pageItems(good.filter((p) => p.jsonLdErrors > 0), (p) => `${p.jsonLdErrors} block(s) failed to parse`));
  add("product_schema_missing", pageItems(indexable.filter((p) => isProductPath(p.finalUrl) && !p.schemaTypes.includes("Product"))));
  add("schema_incomplete", pageItems(good.filter((p) => p.schemaProblems.length), (p) => p.schemaProblems.join("; ")));
  if (home && !home.schemaTypes.includes("Organization") && !home.schemaTypes.includes("OnlineStore")) {
    add("organization_missing", [{ url: home.finalUrl }]);
  }
  add(
    "breadcrumb_missing",
    pageItems(indexable.filter((p) => (isProductPath(p.finalUrl) || isCollectionPath(p.finalUrl)) && !p.schemaTypes.includes("BreadcrumbList"))),
  );
  add(
    "og_missing",
    pageItems(
      indexable.filter((p) => !p.og.title || !p.og.image),
      (p) => [!p.og.title && "og:title", !p.og.description && "og:description", !p.og.image && "og:image"].filter(Boolean).join(", ") + " missing",
    ),
  );
  add("twitter_missing", pageItems(indexable.filter((p) => !p.twitterCard)));

  // ---------------------------------------------------------------- AI search readiness
  const blockedAi = site.robots.aiCrawlers.filter((c) => c.blocked);
  if (blockedAi.length) {
    add(
      "ai_crawlers_blocked",
      blockedAi.map((c) => ({ url: `${site.origin}/robots.txt`, note: `${c.agent} (${c.owner}, ${c.purpose})` })),
    );
  }
  add("ai_nosnippet", pageItems(indexable.filter((p) => p.nosnippet)));
  if (!site.llmsTxt) add("llms_txt_missing", [{ url: `${site.origin}/llms.txt` }]);

  if (input.prelaunch) {
    for (const issue of issues) {
      if (expectedUntilLaunch(issue.code, site, sitewideNoindex)) {
        issue.expected = true;
        issue.points = 0;
      }
    }
  }

  const order: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
  return issues.sort(
    (a, b) => Number(Boolean(a.expected)) - Number(Boolean(b.expected)) || order[a.severity] - order[b.severity] || b.points - a.points || a.code.localeCompare(b.code),
  );
}

/**
 * Findings that are only true because the storefront password is on: robots.txt blocking everything (and so every
 * AI crawler), robots.txt or the sitemap not being served, and noindex on every page. Everything else (titles,
 * descriptions, headings, alt text, structured data, links, speed) is scored as usual.
 */
export function expectedUntilLaunch(code: string, site: SiteResult, sitewideNoindex: boolean): boolean {
  switch (code) {
    case "robots_blocks_all":
    case "robots_missing":
    case "sitemap_missing":
      return true;
    case "ai_crawlers_blocked":
      return site.robots.blocksAll;
    case "home_noindex":
    case "noindex":
      return sitewideNoindex;
    default:
      return false;
  }
}

function sameDoc(a: string, b: string) {
  const n = (s: string) => s.replace(/#.*$/, "").replace(/\/$/, "");
  return n(a) === n(b);
}

function shortPath(url: string) {
  try {
    const u = new URL(url);
    return u.pathname || "/";
  } catch {
    return url;
  }
}

function duplicates(pages: PageResult[], key: (p: PageResult) => string | null): IssueItem[] {
  const groups = new Map<string, PageResult[]>();
  for (const p of pages) {
    const k = key(p)?.trim().toLowerCase();
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const out: IssueItem[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    for (const p of list) out.push({ url: p.finalUrl, note: `Same as ${list.length - 1} other page(s): "${key(p)!.slice(0, 80)}"` });
  }
  return out;
}

/** Each category starts at 100 and loses its issues' points (never below 0). The total is the weighted average. */
export function scoreAudit(issues: Issue[], pagesChecked: number): AuditSummary {
  const categories: CategoryScore[] = CATEGORY_ORDER.map((category) => {
    const lost = issues.filter((i) => i.category === category).reduce((s, i) => s + i.points, 0);
    return { category, score: Math.max(0, Math.round(100 - lost)), weight: CATEGORY_WEIGHTS[category] };
  });
  const totalWeight = categories.reduce((s, c) => s + c.weight, 0);
  const score = Math.round(categories.reduce((s, c) => s + c.score * c.weight, 0) / totalWeight);
  const counts: Record<Severity, number> = { critical: 0, warning: 0, info: 0 };
  let expected = 0;
  for (const i of issues) {
    if (i.expected) expected += 1;
    else counts[i.severity] += 1;
  }
  return { score, categories, pagesChecked, counts, ...(expected ? { expected } : {}) };
}
