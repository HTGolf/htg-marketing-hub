// A tiny fake storefront for the SEO audit e2e tests, with deliberate problems. Also serves fake press pages for
// the backlink checker. Version 2 (POST /__version?v=2) fixes some problems and adds a new one, for the diff.
import http from "node:http";
import { pathToFileURL } from "node:url";

const page = ({ title, description, h1 = [], body = "", head = "", lang = "en", links = [] }) => `<!doctype html>
<html${lang ? ` lang="${lang}"` : ""}>
<head>
<meta charset="utf-8">
${title !== null ? `<title>${title}</title>` : ""}
${description ? `<meta name="description" content="${description}">` : ""}
<meta name="viewport" content="width=device-width, initial-scale=1">
${head}
</head>
<body>
${h1.map((h) => `<h1>${h}</h1>`).join("\n")}
${body}
<nav>${links.map((l) => `<a href="${l}">${l}</a>`).join(" ")}</nav>
</body>
</html>`;

const words = (n) => Array.from({ length: n }, (_, i) => ["premium", "wedge", "golf", "spin", "fitting", "junior", "grind", "turf"][i % 8]).join(" ");
const og = (t) => `<meta property="og:title" content="${t}"><meta property="og:description" content="${t}"><meta property="og:image" content="/img/og.jpg"><meta name="twitter:card" content="summary_large_image">`;
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

export function start({ port = 0 } = {}) {
  let version = 1;
  let delayMs = 0;
  const requests = [];

  function routes(origin) {
    const canonical = (p) => `<link rel="canonical" href="${origin}${p}">`;
    const home = {
      title: "Harry Taylor Golf | Premium wedges and junior golf sets",
      description: "Premium wedges designed by Harry Taylor, and junior golf sets fitted by height for serious young golfers.",
      h1: ["Harry Taylor Golf"],
      head: canonical("/") + og("Harry Taylor Golf") + ld({ "@context": "https://schema.org", "@type": "Organization", name: "Harry Taylor Golf", url: origin }),
      body: `<p>${words(260)}</p><img src="/img/hero.jpg" alt="Harry on the range">`,
      links: ["/products/tour-wedge", "/products/junior-set", "/collections/wedges", "/pages/about", "/pages/missing", "/cart", "/products/moved", "/go-away", ...(version === 2 ? ["/pages/new-broken"] : [])],
    };
    return {
      "/robots.txt": { type: "text/plain", body: `User-agent: *\nDisallow: /cart\nSitemap: ${origin}/sitemap.xml\n\nUser-agent: GPTBot\nDisallow: /\n` },
      "/sitemap.xml": { type: "application/xml", body: `<?xml version="1.0"?><sitemapindex><sitemap><loc>${origin}/sitemap_pages.xml</loc></sitemap></sitemapindex>` },
      "/sitemap_pages.xml": {
        type: "application/xml",
        body: `<?xml version="1.0"?><urlset>${["/", "/products/tour-wedge", "/products/junior-set", "/collections/wedges", "/pages/about", "/pages/old-promo"].map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>`,
      },
      "/": { html: page(home) },
      "/products/tour-wedge": {
        html: page({
          title: "Tour Wedge 56 degree with a versatile sole grind for every lie and every bunker | Harry Taylor Golf",
          description: "The Tour Wedge: a premium 56 degree sand wedge designed by Harry Taylor for spin and control around the green.",
          h1: ["Tour Wedge"],
          head: canonical("/products/tour-wedge") + og("Tour Wedge") + ld({ "@type": "Product", name: "Tour Wedge", offers: { price: "179" } }) + ld({ "@type": "BreadcrumbList", itemListElement: [] }),
          body: `<p>${words(300)}</p><img src="/img/w1.jpg" alt="Sole"><img src="/img/w2.jpg">`,
          links: ["/", "/collections/wedges"],
        }),
      },
      "/products/junior-set":
        version === 1
          ? {
              html: page({
                title: null,
                description: "",
                h1: ["Junior Set", "Fitted by height"],
                head: canonical("/products/junior-set") + og("Junior Set") + `<script type="application/ld+json">{ "@type": "Product", broken </script>`,
                body: `<p>${words(240)}</p>`,
                links: ["/"],
              }),
            }
          : {
              html: page({
                title: "Junior Golf Sets Fitted by Height | Harry Taylor Golf",
                description: "Junior golf sets fitted by height, strength and skill, for young golfers on the path to competing.",
                h1: ["Junior Set"],
                head: canonical("/products/junior-set") + og("Junior Set") + ld({ "@type": "Product", name: "Junior Set", offers: { price: "299" } }) + ld({ "@type": "BreadcrumbList", itemListElement: [{}] }),
                body: `<p>${words(240)}</p>`,
                links: ["/"],
              }),
            },
      "/collections/wedges": {
        html: page({
          title: "Wedges | Harry Taylor Golf",
          description: "Shared description used on two pages of the store for testing duplicates.",
          h1: ["Wedges"],
          head: canonical("/collections/wedges"),
          body: `<p>${words(220)}</p>`,
          links: ["/products/tour-wedge"],
        }),
      },
      "/pages/about": {
        html: page({
          title: "About Harry Taylor | Harry Taylor Golf",
          description: "Shared description used on two pages of the store for testing duplicates.",
          h1: ["About Harry"],
          head: og("About"),
          body: `<h2>Story</h2><h4>Detail</h4><p>${words(40)}</p>`,
          lang: "",
          links: ["/"],
        }),
      },
      "/products/moved": { redirect: "/products/moved-2" },
      "/products/moved-2": { redirect: "/products/tour-wedge" },
      "/go-away": { redirect: "https://evil.example.net/steal" },
      // Fake press pages for the backlink checker.
      "/press/follow": { html: `<html><body><p>Story</p><a href="${origin}/products/tour-wedge">Harry Taylor Golf</a></body></html>` },
      "/press/sponsored": { html: `<html><body><a href="${origin}/" rel="nofollow sponsored">HTG</a></body></html>` },
      "/press/no-link": { html: `<html><body><p>No link here any more.</p></body></html>` },
    };
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://mock");
    const origin = `http://${req.headers.host}`;
    if (url.pathname === "/__version") {
      version = Number(url.searchParams.get("v") ?? 1);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ version }));
    }
    if (url.pathname === "/__delay") {
      delayMs = Number(url.searchParams.get("ms") ?? 0) || 0;
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ delayMs }));
    }
    if (url.pathname === "/__requests") {
      res.writeHead(200, { "Content-Type": "application/json" });
      const out = JSON.stringify(requests);
      if (url.searchParams.get("clear") === "1") requests.length = 0;
      return res.end(out);
    }
    requests.push({ method: req.method, path: url.pathname + url.search, ua: req.headers["user-agent"] ?? "" });
    setTimeout(() => {
      const r = routes(origin)[url.pathname];
      if (!r) {
        res.writeHead(404, { "Content-Type": "text/html" });
        return res.end(req.method === "HEAD" ? undefined : "<html><body><h1>Not found</h1></body></html>");
      }
      if (r.redirect) {
        res.writeHead(301, { Location: r.redirect });
        return res.end();
      }
      res.writeHead(200, { "Content-Type": r.type ?? "text/html; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : (r.body ?? r.html));
    }, delayMs);
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: actual } = server.address();
      resolve({ url: `http://127.0.0.1:${actual}`, close: () => new Promise((r) => {
          server.closeAllConnections?.();
          server.close(r);
        }) });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const s = await start({ port: Number(process.env.MOCK_SITE_PORT ?? 4555) });
  console.log(`mock-site listening on ${s.url}`);
}
