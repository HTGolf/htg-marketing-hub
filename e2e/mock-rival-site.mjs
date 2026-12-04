// A second fake golf store for competitor grading (e2e/seo-competitors.test.mjs): tidier than mock-site.mjs, with
// FAQ structured data and an llms.txt, and one problem of its own (a product without a title). Reached as
// http://localhost:<port> (allowed only with SEO_ALLOW_LOCAL=1). The request log lets tests check what was fetched.
import http from "node:http";

const words = (n) => Array.from({ length: n }, (_, i) => ["forged", "wedge", "spin", "grind", "bounce", "bunker", "control", "feel"][i % 8]).join(" ");
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

function page(origin, path, { title, description, h1, schema = [], body = "", links = [] }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
${title ? `<title>${title}</title>` : ""}
${description ? `<meta name="description" content="${description}">` : ""}
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="${origin}${path}">
<meta property="og:title" content="${title ?? h1}"><meta property="og:description" content="${description ?? h1}"><meta property="og:image" content="/img/og.jpg"><meta name="twitter:card" content="summary_large_image">
${schema.map(ld).join("\n")}
</head><body><h1>${h1}</h1><p>${words(320)}</p>${body}<nav>${links.map((l) => `<a href="${l}">${l}</a>`).join(" ")}</nav></body></html>`;
}

export function start() {
  const requests = [];
  function routes(origin) {
    const faq = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "Which bounce?", acceptedAnswer: { "@type": "Answer", text: "Mid." } }] };
    const product = (name) => ({ "@context": "https://schema.org", "@type": "Product", name, image: `${origin}/img/p.jpg`, description: name, offers: { "@type": "Offer", price: "169", priceCurrency: "USD", availability: "https://schema.org/InStock" } });
    const nav = ["/products/forged-wedge", "/products/lob-wedge", "/pages/wedge-faq", "/pages/fitting"];
    const html = (path, o) => ({ html: page(origin, path, { links: nav, ...o }) });
    return {
      "/robots.txt": { type: "text/plain", body: `User-agent: *\nDisallow: /checkout\nSitemap: ${origin}/sitemap.xml\n` },
      "/llms.txt": { type: "text/plain", body: "# Rival Golf\n> Forged wedges and fitting.\n- [Wedges](/products/forged-wedge)\n" },
      "/sitemap.xml": { type: "application/xml", body: `<?xml version="1.0"?><urlset>${["/", ...nav].map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>` },
      "/": html("/", {
        title: "Rival Golf | Forged wedges, fitted to your swing",
        description: "Forged wedges with four sole grinds, free online fitting and answers to every wedge question from our tour fitters.",
        h1: "Rival Golf",
        schema: [{ "@context": "https://schema.org", "@type": "Organization", name: "Rival Golf", url: origin, logo: `${origin}/logo.png` }],
        body: '<img src="/img/hero.jpg" alt="Forged wedge at address">',
      }),
      "/products/forged-wedge": html("/products/forged-wedge", {
        title: "Forged Wedge 56° with Four Grinds | Rival Golf",
        description: "Our forged 56 degree wedge in four sole grinds, with a fitting guide and answers to the most asked wedge questions.",
        h1: "Forged Wedge",
        schema: [product("Forged Wedge"), faq, { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Wedges", item: `${origin}/` }] }],
        body: '<img src="/img/w.jpg" alt="Forged wedge sole grind">',
      }),
      "/products/lob-wedge": html("/products/lob-wedge", {
        title: null,
        description: "A 60 degree lob wedge with a low bounce grind for firm turf and tight lies around the green.",
        h1: "Lob Wedge",
        schema: [product("Lob Wedge"), { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Wedges", item: `${origin}/` }] }],
      }),
      "/pages/wedge-faq": html("/pages/wedge-faq", {
        title: "Wedge Questions Answered: Bounce, Grind, Loft | Rival Golf",
        description: "Plain answers to the wedge questions golfers ask most: bounce, grind, loft gapping and when to replace a wedge.",
        h1: "Wedge questions",
        schema: [faq],
      }),
      "/pages/fitting": html("/pages/fitting", {
        title: "Free Online Wedge Fitting in Two Minutes | Rival Golf",
        description: "Answer five questions about your swing and turf and we will recommend the loft, bounce and grind that suit you.",
        h1: "Wedge fitting",
      }),
    };
  }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://mock");
    if (url.pathname === "/__requests") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(requests));
    }
    requests.push({ method: req.method, path: url.pathname, cookie: req.headers.cookie ?? null });
    const r = routes(`http://${req.headers.host}`)[url.pathname];
    if (!r) {
      res.writeHead(404, { "Content-Type": "text/html" });
      return res.end(req.method === "HEAD" ? undefined : "<html><body><h1>Not found</h1></body></html>");
    }
    res.writeHead(200, { "Content-Type": r.type ?? "text/html; charset=utf-8" });
    res.end(req.method === "HEAD" ? undefined : (r.body ?? r.html));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        // localhost, not 127.0.0.1: a different origin from the store (mock-site.mjs), like a real competitor.
        url: `http://localhost:${port}`,
        close: () => new Promise((r) => {
          server.closeAllConnections?.();
          server.close(r);
        }),
      });
    });
  });
}
