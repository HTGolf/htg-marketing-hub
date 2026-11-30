// Fake Meta Graph API: ad account insights (daily account rows and ad-level rows), the ad creative and the
// account itself. The app reaches it via META_API_BASE_URL. Start with { fail: true } for an expired-token error.
import http from "node:http";
import { pathToFileURL } from "node:url";
import { AD_ACCOUNT_ID, ADS, datesBetween, daysAgo, laToday, metaDay } from "./metrics-fixture.mjs";

export const ACCESS_TOKEN = "e2e-fake-meta-token";

const thumb = (label) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="#2f5d3a"/><circle cx="150" cy="170" r="44" fill="#f5f4f1"/><text x="150" y="70" font-family="sans-serif" font-size="22" fill="#f5f4f1" text-anchor="middle">${label}</text></svg>`;

const stat = (type, value) => [
  { action_type: "link_click", value: "999" },
  { action_type: "purchase", value: String(value) },
  { action_type: "omni_purchase", value: String(value) },
];

export function start({ port = 0, fail = false } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://mock");
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/__requests") return send(200, requests);
    const thumbMatch = /^\/thumb\/(\d+)\.svg$/.exec(url.pathname);
    if (thumbMatch) {
      const ad = ADS.find((a) => a.id === thumbMatch[1]);
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      return res.end(thumb(ad ? ad.name.split(" ")[0] : "Ad"));
    }
    requests.push({ path: url.pathname, level: url.searchParams.get("level"), token: url.searchParams.get("access_token") ? "present" : "missing" });

    if (fail || url.searchParams.get("access_token") !== ACCESS_TOKEN) {
      return send(400, {
        error: { message: "Error validating access token: Session has expired.", type: "OAuthException", code: 190, error_subcode: 463, fbtrace_id: "e2eTrace" },
      });
    }
    const m = /^\/(v[\d.]+)\/(.+)$/.exec(url.pathname);
    if (!m) return send(404, { error: { message: "Unknown path", code: 100 } });
    const [, , path] = m;
    const account = `act_${AD_ACCOUNT_ID}`;

    if (path === `${account}/insights`) {
      const range = JSON.parse(url.searchParams.get("time_range") ?? "{}");
      const level = url.searchParams.get("level");
      if (level === "account" && url.searchParams.get("time_increment") === "1") {
        const today = laToday();
        const data = [];
        for (const day of datesBetween(range.since, range.until)) {
          const d = metaDay(daysAgo(day, today));
          if (!d) continue;
          data.push({
            spend: d.spend.toFixed(2),
            inline_link_clicks: String(d.linkClicks),
            actions: stat("purchase", d.purchases),
            action_values: stat("purchase", d.purchaseValue.toFixed(2)),
            account_currency: "USD",
            date_start: day,
            date_stop: day,
          });
        }
        return send(200, { data, paging: { cursors: { before: "a", after: "b" } } });
      }
      if (level === "ad") {
        const data = ADS.map((a) => ({
          ad_id: a.id,
          ad_name: a.name,
          spend: a.spend.toFixed(2),
          inline_link_clicks: String(a.linkClicks),
          actions: stat("purchase", a.purchases),
          action_values: stat("purchase", a.purchaseValue.toFixed(2)),
          date_start: range.since,
          date_stop: range.until,
        }));
        return send(200, { data, paging: { cursors: { before: "a", after: "b" } } });
      }
      return send(400, { error: { message: "Unsupported insights call in mock", code: 100 } });
    }
    if (path === account) return send(200, { id: account, name: "HTG e2e ad account", currency: "USD" });
    const ad = ADS.find((a) => a.id === path);
    if (ad) {
      const host = `http://${req.headers.host}`;
      return send(200, { id: ad.id, creative: { id: `c${ad.id}`, thumbnail_url: `${host}/thumb/${ad.id}.svg` } });
    }
    return send(404, { error: { message: "Unknown object", code: 100 } });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: actual } = server.address();
      resolve({ url: `http://127.0.0.1:${actual}`, requests, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const s = await start({ port: Number(process.env.MOCK_META_PORT ?? 8789), fail: process.env.MOCK_META_FAIL === "1" });
  console.log(`mock-meta listening on ${s.url}`);
}
