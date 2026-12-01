import { describe, expect, it } from "vitest";
import { analyzePage, normalizeInternal, readJsonLd } from "./checks";
import { decodeEntities, metaContent, parseHtml } from "./html";
import { AI_CRAWLERS, blocksEverything, isAllowed, parseRobots, parseSitemap } from "./robots";

const PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Tour Wedge &amp; Co | Harry Taylor Golf</title>
  <meta name="description" content="Premium wedges designed by Harry.">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta property="og:title" content="Tour Wedge">
  <meta property="og:image" content="https://cdn.example.com/w.jpg">
  <link rel="canonical" href="/products/tour-wedge">
  <link rel="alternate" hreflang="en-US" href="https://shop.example.com/products/tour-wedge">
  <link rel="alternate" hreflang="english" href="/fr/products/tour-wedge">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Tour Wedge","offers":{"price":"179"}}</script>
  <script type="application/ld+json">{ broken json </script>
  <script>document.write("<h1>not real</h1>")</script>
  <style>h1 { color: red }</style>
</head>
<body>
  <!-- <h1>commented out</h1> -->
  <svg><title>icon</title></svg>
  <h1>Tour Wedge</h1>
  <h2>Specs</h2>
  <h4>Grind</h4>
  <img src="/a.jpg" alt="Sole view"><img src="/b.jpg"><img src='/c.jpg' alt="">
  <img src="http://insecure.example.com/x.jpg" alt="x">
  <a href="/collections/wedges">Wedges</a>
  <a href="/products/tour-wedge?variant=1">variant</a>
  <a href="https://other.example.net/">elsewhere</a>
  <a href="mailto:hi@example.com">mail</a>
  <a href="/files/spec.pdf">pdf</a>
  <a href="#top">top</a>
  <p>Built for golfers who want more spin around the green.</p>
</body></html>`;

describe("parseHtml", () => {
  it("reads tags tolerantly and ignores scripts, styles, comments and svg titles", () => {
    const p = parseHtml(PAGE);
    expect(p.lang).toBe("en");
    expect(p.title).toBe("Tour Wedge & Co | Harry Taylor Golf");
    expect(p.titleCount).toBe(1);
    expect(p.headings.map((h) => `${h.level}:${h.text}`)).toEqual(["1:Tour Wedge", "2:Specs", "4:Grind"]);
    expect(p.images.map((i) => i.alt)).toEqual(["Sole view", null, "", "x"]);
    expect(p.jsonLd).toHaveLength(2);
    expect(metaContent(p, "description")).toBe("Premium wedges designed by Harry.");
    expect(p.wordCount).toBeGreaterThan(10);
  });

  it("never throws on broken markup", () => {
    for (const junk of ["", "<", "<html", "<a href='x>oops", "<<<>>>", "<title>unclosed", "&#99999999;&bogus;"]) {
      expect(() => parseHtml(junk)).not.toThrow();
    }
    expect(decodeEntities("&#x27;&#39;&lt;&#99999999;")).toBe("''<&#99999999;");
  });
});

describe("analyzePage", () => {
  const origin = "https://shop.example.com";
  const run = (body: string, url = `${origin}/products/tour-wedge`) =>
    analyzePage(
      { url, finalUrl: url, fromSitemap: false, status: 200, error: null, redirects: [], timeMs: 120, bytes: body.length, contentType: "text/html", body },
      origin,
    );

  it("collects every per-page signal", () => {
    const { page, links } = run(PAGE);
    expect(page.h1Count).toBe(1);
    expect(page.headingSkips).toEqual(["H2 to H4"]);
    expect(page.canonical).toBe(`${origin}/products/tour-wedge`);
    expect(page.imagesMissingAlt).toBe(1);
    expect(page.og).toEqual({ title: true, description: false, image: true });
    expect(page.twitterCard).toBe(false);
    expect(page.schemaTypes).toEqual(["Product"]);
    expect(page.jsonLdErrors).toBe(1);
    expect(page.viewport).toBe(true);
    expect(page.hreflangProblems.join(" ")).toMatch(/"english" is not a valid language code/);
    expect(page.hreflangProblems.join(" ")).toMatch(/full address/);
    expect(page.mixedContent).toBe(1);
    expect(page.noindex).toBe(false);
    expect(links).toEqual([`${origin}/collections/wedges`]);
  });

  it("spots noindex and nosnippet", () => {
    const { page } = run('<html><head><meta name="robots" content="noindex, max-snippet:0"></head><body></body></html>');
    expect(page.noindex).toBe(true);
    expect(page.nosnippet).toBe(true);
    expect(page.lang).toBeNull();
  });

  it("does not parse non-HTML or error pages", () => {
    const r = analyzePage(
      { url: `${origin}/x`, finalUrl: `${origin}/x`, fromSitemap: true, status: 404, error: null, redirects: [], timeMs: 1, bytes: 1, contentType: "text/html", body: "<h1>Not found</h1>" },
      origin,
    );
    expect(r.page.html).toBe(false);
    expect(r.links).toEqual([]);
  });

  it("normalises internal links", () => {
    expect(normalizeInternal("/a#b", `${origin}/`, origin)).toBe(`${origin}/a`);
    expect(normalizeInternal("javascript:alert(1)", `${origin}/`, origin)).toBeNull();
    expect(normalizeInternal("//evil.example.net/x", `${origin}/`, origin)).toBeNull();
    expect(normalizeInternal("/img.PNG", `${origin}/`, origin)).toBeNull();
  });
});

describe("readJsonLd", () => {
  it("reads @graph and arrays and checks key fields", () => {
    const r = readJsonLd([
      JSON.stringify({ "@graph": [{ "@type": "Organization", name: "HTG" }, { "@type": ["Product"], name: "W" }] }),
      JSON.stringify([{ "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "Q" }] }, { "@type": "BreadcrumbList", itemListElement: [] }]),
    ]);
    expect(r.types).toEqual(["BreadcrumbList", "FAQPage", "Organization", "Product"]);
    expect(r.problems).toEqual(["Product has no offers (price)", "FAQPage has a question without an answer"]);
    expect(r.errors).toBe(0);
  });
});

describe("robots.txt", () => {
  const robots = parseRobots(`
# Shopify style
User-agent: *
Disallow: /cart
Disallow: /checkouts/
Allow: /checkouts/public$
Sitemap: https://shop.example.com/sitemap.xml

User-agent: GPTBot
User-agent: ClaudeBot
Disallow: /

User-agent: PerplexityBot
Disallow: /private
`);

  it("finds sitemaps and applies the most specific group", () => {
    expect(robots.sitemaps).toEqual(["https://shop.example.com/sitemap.xml"]);
    expect(isAllowed(robots, "Googlebot", "/cart")).toBe(false);
    expect(isAllowed(robots, "Googlebot", "/products/x")).toBe(true);
    expect(isAllowed(robots, "Googlebot", "/checkouts/public")).toBe(true);
    expect(isAllowed(robots, "Googlebot", "/checkouts/public/2")).toBe(false);
    expect(blocksEverything(robots, "Googlebot")).toBe(false);
  });

  it("reports which AI crawlers are blocked", () => {
    const blocked = AI_CRAWLERS.filter((c) => blocksEverything(robots, c.agent)).map((c) => c.agent);
    expect(blocked).toEqual(["GPTBot", "ClaudeBot"]);
  });

  it("detects a site-wide block and handles empty Disallow", () => {
    expect(blocksEverything(parseRobots("User-agent: *\nDisallow: /"), "Googlebot")).toBe(true);
    expect(blocksEverything(parseRobots("User-agent: *\nDisallow:"), "Googlebot")).toBe(false);
    expect(blocksEverything(parseRobots(""), "Googlebot")).toBe(false);
    expect(isAllowed(parseRobots("User-agent: *\nDisallow: /*?q="), "x", "/search?q=1")).toBe(false);
  });
});

describe("sitemaps", () => {
  it("parses url sets and indexes", () => {
    expect(parseSitemap(`<?xml version="1.0"?><sitemapindex><sitemap><loc>https://s.example.com/sitemap_products_1.xml?from=1&amp;to=2</loc></sitemap></sitemapindex>`)).toEqual({
      kind: "index",
      locs: ["https://s.example.com/sitemap_products_1.xml?from=1&to=2"],
    });
    expect(parseSitemap(`<urlset><url><loc> <![CDATA[https://s.example.com/a]]> </loc></url><url><loc>https://s.example.com/b</loc></url></urlset>`).locs).toEqual([
      "https://s.example.com/a",
      "https://s.example.com/b",
    ]);
    expect(parseSitemap("<html>nope</html>").kind).toBe("unknown");
  });
});
