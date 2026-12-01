import { describe, expect, it } from "vitest";
import { buildFixList, cappedCodes, fixListCsv, rowKey, tickStates, type Tick } from "./fix-list";
import { buildOpportunities } from "./opportunities";
import type { Issue } from "./types";

const O = "https://shop.example.com";
const issue = (code: string, severity: Issue["severity"], urls: string[], over: Partial<Issue> = {}): Issue => ({
  code,
  severity,
  category: "content",
  title: code,
  items: urls.map((u) => ({ url: `${O}${u}`, note: `note ${u}` })),
  count: urls.length,
  points: 5,
  ...over,
});

const issues: Issue[] = [
  issue("title_missing", "critical", ["/products/junior-set"]),
  issue("broken_links", "critical", ["/pages/missing"], { category: "links" }),
  issue("title_length", "warning", ["/products/tour-wedge", "/"]),
  issue("images_missing_alt", "warning", ["/pages/about", "/collections/wedges"]),
  issue("robots_blocks_all", "critical", ["/robots.txt"], { expected: true, points: 0, category: "technical" }),
];

describe("buildFixList", () => {
  const rows = buildFixList(issues, O);

  it("keeps the audit's priority order, numbers actionable rows and puts expected ones last without a number", () => {
    expect(rows.map((r) => [r.priority, r.code, r.path])).toEqual([
      [1, "title_missing", "/products/junior-set"],
      [2, "broken_links", "/pages/missing"],
      [3, "title_length", "/products/tour-wedge"],
      [4, "title_length", "/"],
      [5, "images_missing_alt", "/pages/about"],
      [6, "images_missing_alt", "/collections/wedges"],
      [null, "robots_blocks_all", "/robots.txt"],
    ]);
    expect(rows.at(-1)!.expected).toBe(true);
    expect(rows.at(-1)!.howToFix).toMatch(/No action needed/);
  });

  it("offers Fix only where Shopify has an editable resource and field", () => {
    const fix = Object.fromEntries(rows.map((r) => [`${r.code} ${r.path}`, r.fix]));
    expect(fix["title_missing /products/junior-set"]).toEqual({ field: "seo_title", resource: { type: "product", handle: "junior-set" } });
    expect(fix["title_length /"]).toBeNull(); // home page
    expect(fix["broken_links /pages/missing"]).toBeNull(); // not a fixable check
    expect(fix["images_missing_alt /pages/about"]).toBeNull(); // page images live in the page HTML
    expect(fix["images_missing_alt /collections/wedges"]).toEqual({ field: "image_alt", resource: { type: "collection", handle: "wedges" } });
    expect(fix["robots_blocks_all /robots.txt"]).toBeNull();
  });

  it("carries the problem, the page and how to fix it", () => {
    const r = rows[0];
    expect(r.problem).toBe("title_missing");
    expect(r.url).toBe(`${O}/products/junior-set`);
    expect(r.howToFix).toMatch(/Search engine listing/);
    expect(r.key).toBe(rowKey("title_missing", `${O}/products/junior-set`));
  });
});

describe("tickStates", () => {
  const rows = buildFixList(issues, O);
  const auditAt = "2026-12-01T10:00:00Z";
  const tick = (code: string, path: string, at: string): Tick => ({ issue_code: code, page_url: `${O}${path}`, ticked_at: at, ticked_by_name: "sam" });

  it("pending after the audit, still present or confirmed fixed before it", () => {
    const states = tickStates(
      [
        tick("title_missing", "/products/junior-set", "2026-12-01T11:00:00Z"),
        tick("title_length", "/products/tour-wedge", "2026-11-30T09:00:00Z"),
        tick("description_missing", "/products/tour-wedge", "2026-11-30T09:00:00Z"),
      ],
      rows,
      auditAt,
    );
    expect(states.map((s) => s.status)).toEqual(["pending", "still_present", "fixed"]);
  });

  it("can't confirm when the audit cut that check's list short", () => {
    const capped = cappedCodes([issue("thin_content", "info", ["/a"], { count: 80 })]);
    const [s] = tickStates([tick("thin_content", "/b", "2026-11-30T09:00:00Z")], rows, auditAt, capped);
    expect(s.status).toBe("unconfirmed");
  });

  it("an expected-until-launch finding is never 'still present'", () => {
    const [s] = tickStates([tick("robots_blocks_all", "/robots.txt", "2026-11-30T09:00:00Z")], rows, auditAt);
    expect(s.status).toBe("fixed");
  });
});

describe("fixListCsv", () => {
  it("one row per problem and page with priority, done, how to fix and Fix availability; safe cells", () => {
    const rows = buildFixList([...issues, issue("title_duplicate", "warning", ["/products/=cmd"])], O);
    const ticks = tickStates([{ issue_code: "title_missing", page_url: `${O}/products/junior-set`, ticked_at: "2026-11-01T00:00:00Z", ticked_by_name: null }], rows, "2026-12-01T00:00:00Z");
    const csv = fixListCsv(rows, ticks);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Priority,Done,Severity,Category,Problem,Page,Address,Detail,How to fix,Fix in the hub,Why it matters");
    expect(lines[1]).toMatch(/^1,Ticked \(still found\),critical,On-page content,title_missing,\/products\/junior-set,https:\/\/shop\.example\.com\/products\/junior-set,note/);
    expect(lines[1]).toMatch(/Yes: SEO title/);
    expect(lines.find((l) => l.includes("robots_blocks_all"))).toMatch(/^Expected until launch,No action needed,/);
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("adds the keyword opportunities after the audit rows, with why, what would help and whether Fix works", () => {
    const rows = buildFixList(issues, O);
    const opps = buildOpportunities({
      queries: [{ key: "golf wedges", clicks: 9, impressions: 900, ctr: 0.01, position: 8.2 }, { key: "=sum(1)", clicks: 0, impressions: 80, ctr: 0, position: 9 }],
      pages: [],
      pairs: [{ query: "golf wedges", page: "https://live.example/collections/wedges", clicks: 9, impressions: 900, ctr: 0.01, position: 8.2 }],
      issues: [],
      origin: O,
    });
    const lines = fixListCsv(rows, [], opps, "last 28 days").trim().split("\r\n");
    const kw = lines.filter((l) => l.startsWith("Keyword,"));
    expect(kw[0]).toMatch(/^Keyword,,opportunity,Search \(Google\),"Close to the top: ""golf wedges""",\/collections\/wedges,https:\/\/shop\.example\.com\/collections\/wedges,/);
    expect(kw[0]).toMatch(/"Yes: SEO title, Meta description","Google Search Console, last 28 days: 9 clicks, 900 impressions, CTR 1\.0%, average position 8\.2"$/);
    // A query with no known page: instructions only, no Fix.
    expect(kw.find((l) => l.includes("=sum(1)"))).toMatch(/the page that should rank for it.*",No,"Google/);
    // Keyword rows come after every audit row.
    expect(lines.findIndex((l) => l.startsWith("Keyword,"))).toBeGreaterThan(lines.findIndex((l) => l.includes("robots_blocks_all")));
  });
});
