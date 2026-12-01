// Fake Google for the Search Console connector: the service account token endpoint (POST /token), sites.get
// (GET /webmasters/v3/sites/<property>) and Search Analytics (POST .../searchAnalytics/query) for the dimensions
// the app asks for (date; query; page; query+page). The app reaches it only through GSC_API_BASE_URL, which the
// end-to-end runner sets and production never does. Pages are on a made-up live domain, so the app has to map them
// onto the audited site by path. `POST /__mode?data=0` makes it answer like a pre-launch property (no rows).
import http from "node:http";
import { pathToFileURL } from "node:url";

export const LIVE = "https://www.harrytaylorgolf.test";

// [query, page path, clicks, impressions, position] for the current period. Built so each rule fires once:
// close to the top (golf wedges, junior golf clubs by height), few clicks for the position (56 degree wedge),
// a query whose page is the home page (no Fix), and audit title/description problems on pages with impressions.
const PAIRS = [
  ["harry taylor golf", "/", 120, 300, 1.2],
  ["golf wedges", "/collections/wedges", 18, 900, 8.2],
  ["56 degree wedge", "/products/tour-wedge", 6, 600, 3.1],
  ["junior golf clubs by height", "/products/junior-set", 2, 400, 12.5],
  ["harry taylor wedges", "/", 3, 150, 5.5],
  ["golf gloves", "/collections/wedges", 0, 200, 35],
  ["about harry taylor", "/pages/about", 1, 40, 9],
];

function aggregate(index) {
  const by = new Map();
  for (const p of PAIRS) {
    const key = index === 0 ? p[0] : `${LIVE}${p[1]}`;
    const cur = by.get(key) ?? { clicks: 0, impressions: 0, weighted: 0 };
    cur.clicks += p[2];
    cur.impressions += p[3];
    cur.weighted += p[3] * p[4];
    by.set(key, cur);
  }
  return [...by.entries()]
    .map(([k, v]) => ({ keys: [k], clicks: v.clicks, impressions: v.impressions, ctr: v.clicks / v.impressions, position: v.weighted / v.impressions }))
    .sort((a, b) => b.clicks - a.clicks);
}

function days(start, end) {
  const out = [];
  for (let d = new Date(`${start}T00:00:00Z`); d <= new Date(`${end}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

export function start({ port = 0 } = {}) {
  const requests = [];
  let data = true;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url, "http://mock");
      const raw = Buffer.concat(chunks).toString();
      const send = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === "/__requests") {
        const out = [...requests];
        if (url.searchParams.get("clear") === "1") requests.length = 0;
        return send(200, out);
      }
      if (url.pathname === "/__mode" && req.method === "POST") {
        data = url.searchParams.get("data") !== "0";
        return send(200, { data });
      }
      let body = null;
      try {
        body = raw.startsWith("{") ? JSON.parse(raw) : null;
      } catch {}
      requests.push({ method: req.method, path: url.pathname, body });

      if (url.pathname === "/token" && req.method === "POST") {
        const form = new URLSearchParams(raw);
        if (form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:jwt-bearer" || (form.get("assertion") ?? "").split(".").length !== 3) {
          return send(400, { error: "invalid_grant" });
        }
        return send(200, { access_token: "e2e-google-token", expires_in: 3600, token_type: "Bearer" });
      }
      if (req.headers.authorization !== "Bearer e2e-google-token") return send(401, { error: { code: 401, status: "UNAUTHENTICATED" } });

      const sa = /^\/webmasters\/v3\/sites\/([^/]+)\/searchAnalytics\/query$/.exec(url.pathname);
      if (sa && req.method === "POST") {
        if (!data) return send(200, { responseAggregationType: "auto" });
        const dims = (body?.dimensions ?? []).join(",");
        let rows = [];
        if (dims === "date") {
          rows = days(body.startDate, body.endDate).map((d, i) => ({ keys: [d], clicks: 3 + (i % 5), impressions: 60 + ((i * 7) % 40), ctr: 0.05, position: 7 + (i % 3) }));
          rows.forEach((r) => (r.ctr = r.clicks / r.impressions));
        } else if (dims === "query") rows = aggregate(0);
        else if (dims === "page") rows = aggregate(1);
        else if (dims === "query,page") {
          rows = PAIRS.map((p) => ({ keys: [p[0], `${LIVE}${p[1]}`], clicks: p[2], impressions: p[3], ctr: p[2] / p[3], position: p[4] })).sort((a, b) => b.clicks - a.clicks);
        }
        return send(200, { rows: rows.slice(0, body?.rowLimit ?? 1000), responseAggregationType: "byProperty" });
      }
      const site = /^\/webmasters\/v3\/sites\/([^/]+)$/.exec(url.pathname);
      if (site && req.method === "GET") return send(200, { siteUrl: decodeURIComponent(site[1]), permissionLevel: "siteRestrictedUser" });
      return send(404, { error: { code: 404, message: "Not found" } });
    });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: actual } = server.address();
      resolve({ url: `http://127.0.0.1:${actual}`, requests, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const s = await start({ port: Number(process.env.MOCK_GOOGLE_PORT ?? 8790) });
  console.log(`mock-google listening on ${s.url}`);
}
