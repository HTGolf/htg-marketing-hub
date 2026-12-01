import { describe, expect, it } from "vitest";
import { finalizeAudit, initialState, runStep } from "./crawl";
import { csvCell, diffAudits, issuesToCsv } from "./diff";
import { buildIssues, issuePoints, scoreAudit } from "./issues";
import { RULES } from "./rules";
import type { Issue, PageResult, SiteResult } from "./types";

const ORIGIN = "https://shop.example.com";

function page(path: string, over: Partial<PageResult> = {}): PageResult {
  const url = `${ORIGIN}${path}`;
  return {
    url,
    finalUrl: url,
    fromSitemap: true,
    status: 200,
    error: null,
    redirects: [],
    timeMs: 200,
    bytes: 50_000,
    html: true,
    title: `A good title for ${path} | Harry Taylor`,
    titleCount: 1,
    description: `A helpful description of ${path} that is long enough to show fully in search results for shoppers.`,
    h1Count: 1,
    headingSkips: [],
    canonical: url,
    canonicalCount: 1,
    noindex: false,
    nosnippet: false,
    imagesTotal: 2,
    imagesMissingAlt: 0,
    og: { title: true, description: true, image: true },
    twitterCard: true,
    schemaTypes: path === "/" ? ["Organization"] : ["BreadcrumbList", "Product"],
    jsonLdErrors: 0,
    schemaProblems: [],
    lang: "en",
    viewport: true,
    hreflangCount: 0,
    hreflangProblems: [],
    wordCount: 400,
    mixedContent: 0,
    linksOut: 3,
    ...over,
  };
}

const site = (over: Partial<SiteResult> = {}): SiteResult => ({
  origin: ORIGIN,
  robots: {
    present: true,
    status: 200,
    blocksAll: false,
    sitemapsListed: 1,
    aiCrawlers: [{ agent: "GPTBot", owner: "OpenAI", purpose: "x", blocked: false }],
  },
  sitemap: { present: true, url: `${ORIGIN}/sitemap.xml`, isIndex: false, children: 0, urls: 3 },
  httpsRedirect: "ok",
  www: { status: "ok", alternate: `https://www.shop.example.com/` },
  llmsTxt: true,
  ...over,
});

const clean = () => [page("/"), page("/products/a"), page("/products/b")];

describe("buildIssues and scoring", () => {
  it("gives a clean site 100 with no issues", () => {
    const issues = buildIssues({ site: site(), pages: clean(), linkResults: {}, linkSources: {}, sitemapUrls: [] });
    expect(issues).toEqual([]);
    expect(scoreAudit(issues, 3)).toMatchObject({ score: 100, counts: { critical: 0, warning: 0, info: 0 } });
  });

  it("finds page problems, duplicates and broken links", () => {
    const pages = [
      page("/", { noindex: true }),
      page("/products/a", { title: null, imagesMissingAlt: 2, schemaTypes: [] }),
      page("/products/b", { description: "Same", h1Count: 2 }),
      page("/products/c", { description: "same" }),
      page("/gone", { status: 404, html: false }),
      page("/old", { redirects: [{ url: `${ORIGIN}/old`, status: 301 }, { url: `${ORIGIN}/older`, status: 301 }], finalUrl: `${ORIGIN}/new` }),
    ];
    const issues = buildIssues({
      site: site({ llmsTxt: false, robots: { ...site().robots, aiCrawlers: [{ agent: "GPTBot", owner: "OpenAI", purpose: "x", blocked: true }] } }),
      pages,
      linkResults: { [`${ORIGIN}/missing`]: { status: 404, error: null } },
      linkSources: { [`${ORIGIN}/missing`]: [`${ORIGIN}/products/a`], [`${ORIGIN}/gone`]: [`${ORIGIN}/`] },
      sitemapUrls: [],
    });
    const codes = issues.map((i) => i.code);
    for (const c of ["home_noindex", "title_missing", "images_missing_alt", "product_schema_missing", "description_duplicate", "h1_multiple", "page_error", "redirect_chain", "broken_links", "ai_crawlers_blocked", "llms_txt_missing"]) {
      expect(codes).toContain(c);
    }
    // Criticals first.
    expect(issues[0].severity).toBe("critical");
    const broken = issues.find((i) => i.code === "broken_links")!;
    expect(broken.items.map((i) => i.url).sort()).toEqual([`${ORIGIN}/gone`, `${ORIGIN}/missing`]);
    expect(broken.items.find((i) => i.url.endsWith("/missing"))!.note).toMatch(/Status 404\. Linked from \/products\/a/);
    // llms.txt is informational only.
    expect(issues.find((i) => i.code === "llms_txt_missing")!.points).toBe(0);
    const summary = scoreAudit(issues, pages.length);
    expect(summary.score).toBeLessThan(100);
    expect(summary.categories.map((c) => c.weight).reduce((a, b) => a + b)).toBe(100);
  });

  it("judges a page reached by redirect only once", () => {
    const pages = [page("/products/a"), page("/old", { finalUrl: `${ORIGIN}/products/a`, redirects: [{ url: `${ORIGIN}/old`, status: 301 }] }), page("/")];
    const issues = buildIssues({ site: site(), pages, linkResults: {}, linkSources: {}, sitemapUrls: [] });
    expect(issues.map((i) => i.code)).not.toContain("title_duplicate");
  });

  it("scales page penalties by the share of pages affected", () => {
    expect(issuePoints(RULES.title_missing, 1, 10)).toBe(11.5); // 25 * (0.4 + 0.6 * 0.1)
    expect(issuePoints(RULES.title_missing, 10, 10)).toBe(25);
    expect(issuePoints(RULES.robots_blocks_all, 1, 10)).toBe(25);
  });

  it("never lets a category drop below zero", () => {
    const many: Issue[] = Array.from({ length: 10 }, (_, i) => ({
      code: `x${i}`,
      severity: "critical",
      category: "technical",
      title: "x",
      items: [],
      count: 1,
      points: 25,
    }));
    const s = scoreAudit(many, 5);
    expect(s.categories.find((c) => c.category === "technical")!.score).toBe(0);
    expect(s.score).toBe(70);
  });
});

describe("diffAudits", () => {
  const issue = (code: string, urls: string[]): Issue => ({
    code,
    severity: "warning",
    category: "content",
    title: code,
    items: urls.map((url) => ({ url })),
    count: urls.length,
    points: 10,
  });
  it("splits fixed, new and still open by check and address", () => {
    const d = diffAudits([issue("a", ["/1", "/2"]), issue("b", ["/1"])], [issue("a", ["/2", "/3"]), issue("c", ["/9"])]);
    expect(d.fixed).toEqual([
      { code: "a", title: "a", severity: "warning", urls: ["/1"] },
      { code: "b", title: "b", severity: "warning", urls: ["/1"] },
    ]);
    expect(d.added.map((e) => [e.code, e.urls])).toEqual([
      ["a", ["/3"]],
      ["c", ["/9"]],
    ]);
    expect(d.open.map((e) => [e.code, e.urls])).toEqual([["a", ["/2"]]]);
    expect(d.counts).toEqual({ fixed: 2, added: 2, open: 1 });
  });
});

describe("CSV export", () => {
  it("escapes quotes, commas, new lines and formula starts", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(null)).toBe("");
    const csv = issuesToCsv([{ code: "title_missing", severity: "critical", category: "content", title: "Pages without a title", items: [{ url: "https://x.example.com/a" }], count: 1, points: 25 }]);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Severity,Category,Issue,Address,Detail,Why it matters,How to fix");
    expect(lines[1]).toMatch(/^critical,On-page content,Pages without a title,https:\/\/x\.example\.com\/a,,/);
  });
});

describe("crawler steps", () => {
  const cfg = { ok: true as const, siteUrl: `${ORIGIN}/`, origin: ORIGIN, host: "shop.example.com", maxPages: 4, allowLocal: false, stepMs: 30_000 };
  const htmlPage = (title: string, links: string[]) =>
    `<html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1>${links.map((l) => `<a href="${l}">x</a>`).join("")}</body></html>`;
  const site: Record<string, { status: number; body?: string; type?: string; location?: string }> = {
    [`${ORIGIN}/robots.txt`]: { status: 200, type: "text/plain", body: `User-agent: *\nDisallow: /cart\nSitemap: ${ORIGIN}/sitemap.xml\n\nUser-agent: GPTBot\nDisallow: /` },
    [`${ORIGIN}/sitemap.xml`]: { status: 200, type: "application/xml", body: `<sitemapindex><sitemap><loc>${ORIGIN}/sitemap_pages.xml</loc></sitemap><sitemap><loc>https://evil.example.net/s.xml</loc></sitemap></sitemapindex>` },
    [`${ORIGIN}/sitemap_pages.xml`]: { status: 200, type: "text/xml", body: `<urlset><url><loc>${ORIGIN}/a</loc></url><url><loc>${ORIGIN}/cart</loc></url><url><loc>${ORIGIN}/gone</loc></url></urlset>` },
    [`${ORIGIN}/`]: { status: 200, body: htmlPage("Home", ["/a", "/b", "/c", "/d", "/broken", "https://evil.example.net/"]) },
    [`${ORIGIN}/a`]: { status: 200, body: htmlPage("A", ["/"]) },
    [`${ORIGIN}/b`]: { status: 200, body: htmlPage("B", []) },
    [`${ORIGIN}/gone`]: { status: 404, body: "nope" },
    "http://shop.example.com/": { status: 301, location: `${ORIGIN}/` },
    "https://www.shop.example.com/": { status: 301, location: `${ORIGIN}/` },
  };
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const r = site[url];
    if (!r) return new Response("missing", { status: 404, headers: { "content-type": "text/html" } });
    const headers: Record<string, string> = { "content-type": r.type ?? "text/html" };
    if (r.location) headers.location = r.location;
    return new Response(r.body ?? null, { status: r.status, headers });
  }) as typeof fetch;
  const lookup = async () => [{ address: "93.184.216.34" }];

  it("runs site, pages and links phases to completion within budgets", async () => {
    let state = initialState();
    let clock = 0;
    for (let i = 0; i < 20 && state.phase !== "finalize"; i++) {
      state = await runStep(state, cfg, { fetchImpl, lookup, now: () => (clock += 1000), budgetMs: 20_000, timeoutMs: 1000 });
      // JSON round trip, as the state is stored in the database between steps.
      state = JSON.parse(JSON.stringify(state));
    }
    expect(state.phase).toBe("finalize");
    expect(state.site!.httpsRedirect).toBe("ok");
    expect(state.site!.www.status).toBe("ok");
    expect(state.site!.sitemap).toMatchObject({ present: true, isIndex: true, urls: 3 });
    expect(state.site!.robots.aiCrawlers.find((c) => c.agent === "GPTBot")!.blocked).toBe(true);
    // Home first, then the sitemap; /cart is skipped because robots.txt disallows it; max 4 pages.
    expect(state.pages.map((p) => p.url)).toEqual([`${ORIGIN}/`, `${ORIGIN}/a`, `${ORIGIN}/gone`, `${ORIGIN}/b`]);
    expect(calls.some((c) => c.includes("evil.example.net"))).toBe(false);
    expect(calls).not.toContain(`${ORIGIN}/cart`);
    // Uncrawled links are status checked.
    expect(state.linkResults[`${ORIGIN}/broken`]).toEqual({ status: 404, error: null });
    const { issues, summary } = finalizeAudit(state);
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(["broken_links", "page_error", "sitemap_bad_urls", "ai_crawlers_blocked"]));
    expect(summary.pagesChecked).toBe(4);
  });
});

describe("pre-launch scoring", () => {
  it("only noindex on every page counts as the password's doing; partial noindex is scored", () => {
    const pages = [page("/"), page("/products/a", { noindex: true })];
    const blocked = site({ robots: { ...site().robots, blocksAll: true } });
    const issues = buildIssues({ prelaunch: true, site: blocked, pages, linkResults: {}, linkSources: {}, sitemapUrls: [] });
    expect(issues.find((i) => i.code === "noindex")!.expected).toBeUndefined();
    expect(issues.find((i) => i.code === "robots_blocks_all")!).toMatchObject({ expected: true, points: 0 });
    const all = buildIssues({ prelaunch: true, site: blocked, pages: pages.map((p) => ({ ...p, noindex: true })), linkResults: {}, linkSources: {}, sitemapUrls: [] });
    expect(all.find((i) => i.code === "noindex")!.expected).toBe(true);
    expect(all.find((i) => i.code === "home_noindex")!.expected).toBe(true);
    // Not pre-launch: the same findings are scored as always.
    const live = buildIssues({ site: blocked, pages, linkResults: {}, linkSources: {}, sitemapUrls: [] });
    expect(live.some((i) => i.expected)).toBe(false);
    expect(live.find((i) => i.code === "robots_blocks_all")!.points).toBeGreaterThan(0);
    const scored = scoreAudit(all, 2);
    expect(scored.counts.critical).toBe(0);
    expect(scored.expected).toBe(all.filter((i) => i.expected).length);
    // The comparison with the previous run leaves expected findings out.
    expect(diffAudits([], all).added.map((e) => e.code)).not.toContain("robots_blocks_all");
    expect(issuesToCsv(all)).toMatch(/Expected until launch \(the store is password protected; not scored\)/);
  });
});
