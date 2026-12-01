import { describe, expect, it } from "vitest";
import type { GscPairRow, GscTopRow } from "./gsc-data";
import { buildOpportunities, expectedCtr, EXPECTED_CTR_BY_POSITION, OPPORTUNITY_RULES, PAGE_TWO_CTR, toAuditUrl, bestPageByQuery } from "./opportunities";
import type { Issue } from "./types";

const LIVE = "https://harrytaylorgolf.com";
const AUDIT = "https://htgolf.myshopify.com";
const q = (key: string, impressions: number, position: number, clicks = 0): GscTopRow => ({ key, clicks, impressions, ctr: impressions ? clicks / impressions : 0, position });
const pg = (path: string, impressions: number, position: number, clicks = 0): GscTopRow => q(`${LIVE}${path}`, impressions, position, clicks);
const pair = (query: string, path: string, impressions: number, position = 8): GscPairRow => ({ query, page: `${LIVE}${path}`, clicks: 0, impressions, ctr: 0, position });
const issue = (code: string, title: string, paths: string[], extra: Partial<Issue> = {}): Issue => ({
  code,
  severity: "warning",
  category: "content",
  title,
  items: paths.map((p) => ({ url: `${AUDIT}${p}` })),
  count: paths.length,
  points: 5,
  ...extra,
});
const base = { queries: [] as GscTopRow[], pages: [] as GscTopRow[], pairs: [] as GscPairRow[], issues: [] as Issue[], origin: AUDIT };

describe("the CTR benchmark", () => {
  it("is one rough curve: page one by position, page two flat, nothing beyond", () => {
    expect(expectedCtr(1)).toBe(EXPECTED_CTR_BY_POSITION[0]);
    expect(expectedCtr(3.4)).toBe(EXPECTED_CTR_BY_POSITION[2]);
    expect(expectedCtr(10)).toBe(EXPECTED_CTR_BY_POSITION[9]);
    expect(expectedCtr(14)).toBe(PAGE_TWO_CTR);
    expect(expectedCtr(21)).toBeNull();
    expect(expectedCtr(0)).toBeNull();
    // Falls as the position gets worse.
    for (let i = 1; i < EXPECTED_CTR_BY_POSITION.length; i++) expect(EXPECTED_CTR_BY_POSITION[i]).toBeLessThan(EXPECTED_CTR_BY_POSITION[i - 1]);
  });
});

describe("mapping Google's pages to the audited site", () => {
  it("keeps the path on the audit's origin (live domain and .myshopify.com share handles)", () => {
    expect(toAuditUrl(`${LIVE}/products/tour-wedge?variant=1#x`, AUDIT)).toBe(`${AUDIT}/products/tour-wedge`);
    expect(toAuditUrl("not a url", AUDIT)).toBeNull();
  });

  it("picks the page with the most impressions for each query", () => {
    const best = bestPageByQuery([pair("golf wedges", "/", 10), pair("golf wedges", "/collections/wedges", 80)]);
    expect(best.get("golf wedges")?.page).toBe(`${LIVE}/collections/wedges`);
  });
});

describe("close to the top", () => {
  it("lists queries at about positions 4 to 20 with meaningful impressions, mapped to their page with Fix", () => {
    const out = buildOpportunities({
      ...base,
      queries: [q("golf wedges", 900, 8.2, 18), q("brand", 900, 1.3, 400), q("too few", 20, 9), q("far away", 500, 35), q("on page two", 400, 12.5, 2)],
      pairs: [pair("golf wedges", "/collections/wedges", 900), pair("on page two", "/products/junior-set", 400)],
    });
    const close = out.filter((o) => o.kind === "close_to_top");
    expect(close.map((o) => o.query)).toEqual(["golf wedges", "on page two"]);
    const w = close[0];
    expect(w.pageUrl).toBe(`${AUDIT}/collections/wedges`);
    expect(w.path).toBe("/collections/wedges");
    expect(w.why).toMatch(/"golf wedges" shows on \/collections\/wedges at position 8\.2 on average \(900 impressions\)\. That is the lower half of page one/);
    expect(w.help).toMatch(/Use "golf wedges" naturally in the SEO title and meta description of \/collections\/wedges/);
    expect(w.fixes.map((f) => f.field)).toEqual(["seo_title", "seo_description"]);
    expect(w.fixes[0].resource).toEqual({ type: "collection", handle: "wedges" });
    expect(close[1].why).toMatch(/page two of Google/);
  });

  it("uses the edges of the range", () => {
    const { closeMinPosition: lo, closeMaxPosition: hi, closeMinImpressions: n } = OPPORTUNITY_RULES;
    const out = buildOpportunities({ ...base, queries: [q("a", n, lo), q("b", n, hi), q("c", n, lo - 0.1), q("d", n - 1, 8), q("e", n, hi + 0.1)] });
    expect(out.filter((o) => o.kind === "close_to_top").map((o) => o.query)).toEqual(["a", "b"]);
  });

  it("a query on the home page (or with no known page) has instructions but no Fix", () => {
    const out = buildOpportunities({
      ...base,
      queries: [q("harry taylor wedges", 150, 5.5, 3), q("no page", 120, 7)],
      pairs: [pair("harry taylor wedges", "/", 150)],
    });
    const home = out.find((o) => o.query === "harry taylor wedges")!;
    expect(home.path).toBe("/");
    expect(home.fixes).toEqual([]);
    expect(home.help).toMatch(/of \//);
    const none = out.find((o) => o.query === "no page")!;
    expect([none.page, none.pageUrl, none.path, none.fixes.length]).toEqual([null, null, null, 0]);
    expect(none.help).toMatch(/the page that should rank for it/);
  });

  it("without the audit set up nothing maps to Shopify", () => {
    const out = buildOpportunities({ ...base, origin: null, queries: [q("golf wedges", 900, 8.2)], pairs: [pair("golf wedges", "/collections/wedges", 900)] });
    expect(out[0].pageUrl).toBeNull();
    expect(out[0].fixes).toEqual([]);
  });
});

describe("few clicks for the position", () => {
  it("flags queries and pages well below the benchmark, with the numbers in the reason", () => {
    const out = buildOpportunities({
      ...base,
      // Position 3: about 10% is typical; 1% is far below. 8% at position 3 is fine.
      queries: [q("56 degree wedge", 600, 3, 6), q("fine", 600, 3, 48)],
      pages: [pg("/products/tour-wedge", 700, 3, 10), pg("/pages/fitting", 300, 2, 3)],
      pairs: [pair("56 degree wedge", "/products/tour-wedge", 600, 3)],
    });
    const low = out.filter((o) => o.kind === "low_ctr");
    expect(low.map((o) => o.query ?? o.path)).toEqual(["56 degree wedge", "/pages/fitting"]);
    expect(low[0].expectedCtr).toBe(0.1);
    expect(low[0].why).toMatch(/"56 degree wedge" was seen 600 times on \/products\/tour-wedge at position 3\.0 but clicked 1\.0% of the time; about 10% is typical there \(a rough guide\)/);
    expect(low[0].fixes.map((f) => f.field)).toEqual(["seo_title", "seo_description"]);
    // The tour wedge page isn't listed twice for the same reason.
    expect(low.some((o) => o.subject === "page" && o.path === "/products/tour-wedge")).toBe(false);
    expect(low[1].subject).toBe("page");
    expect(low[1].fixes[0].resource).toEqual({ type: "page", handle: "fitting" });
  });

  it("needs enough impressions and a position within page two", () => {
    const { lowCtrMinImpressions: n } = OPPORTUNITY_RULES;
    const out = buildOpportunities({ ...base, queries: [q("few", n - 1, 2, 0), q("far", 5000, 25, 0), q("enough", n, 2, 0)] });
    expect(out.filter((o) => o.kind === "low_ctr").map((o) => o.query)).toEqual(["enough"]);
  });
});

describe("title and description problems on pages Google shows", () => {
  const issues = [
    issue("title_missing", "Pages without a title", ["/products/junior-set"]),
    issue("description_duplicate", "Descriptions used on more than one page", ["/pages/about", "/collections/wedges"]),
    issue("images_missing_alt", "Images without alt text", ["/pages/about"]),
    issue("heading_order", "Headings out of order", ["/pages/about"]),
    issue("description_missing", "Pages without a description", ["/products/hidden"], { expected: true }),
  ];

  it("joins the audit by path and offers Fix for the field the check is about", () => {
    const out = buildOpportunities({
      ...base,
      issues,
      pages: [pg("/products/junior-set", 400, 12.5, 2), pg("/pages/about", 40, 9, 1), pg("/products/hidden", 50, 9), pg("/", 450, 2.4, 123)],
    });
    const meta = out.filter((o) => o.kind === "meta_issue");
    expect(meta.map((o) => [o.path, o.issueCode])).toEqual([
      ["/products/junior-set", "title_missing"],
      ["/pages/about", "description_duplicate"],
    ]);
    expect(meta[0].why).toBe("Google showed /products/junior-set 400 times, and the latest audit found: pages without a title.");
    expect(meta[0].fixes).toEqual([{ field: "seo_title", resource: { type: "product", handle: "junior-set" } }]);
    expect(meta[1].fixes.map((f) => f.field)).toEqual(["seo_description"]);
    expect(meta[1].help).toBe("Give /pages/about its own meta description (about 120 to 160 characters) that says what the page offers.");
  });

  it("skips pages without impressions", () => {
    const out = buildOpportunities({ ...base, issues, pages: [pg("/products/junior-set", 0, 0)] });
    expect(out).toEqual([]);
  });
});

describe("the list", () => {
  it("is empty without Search Console data (pre-launch)", () => {
    expect(buildOpportunities(base)).toEqual([]);
  });

  it("puts the most impressions first and stops at the limit", () => {
    const queries = Array.from({ length: 60 }, (_, i) => q(`query ${i}`, 100 + i, 8));
    const out = buildOpportunities({ ...base, queries });
    expect(out).toHaveLength(OPPORTUNITY_RULES.maxRows);
    expect(out[0].query).toBe("query 59");
    expect(new Set(out.map((o) => o.id)).size).toBe(out.length);
  });
});
