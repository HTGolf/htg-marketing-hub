// Fake Meta Graph API: ad account insights (daily account rows and ad-level rows), the ad creative and the
// account itself. The app reaches it via META_API_BASE_URL. Start with { fail: true } for an expired-token error.
//
// Also the Instagram content publishing endpoints (Instagram API with Facebook Login): /me/accounts discovery,
// content_publishing_limit, image and carousel containers (it downloads image_url and refuses anything that is not
// a JPEG between 4:5 and 1.91:1, like Instagram), container status_code, media_publish and the permalink. Test-only
// control: GET /__ig (containers and published posts), POST /__ig (knobs: quotaUsage, deny, publishError).
import http from "node:http";
import { pathToFileURL } from "node:url";
import { AD_ACCOUNT_ID, ADS, datesBetween, daysAgo, laToday, metaDay } from "./metrics-fixture.mjs";

export const ACCESS_TOKEN = "e2e-fake-meta-token";
export const PAGE_ID = "100000000000001";
export const IG_USER_ID = "17841400000000001";
export const IG_USERNAME = "htg_e2e";

/** Width and height from a JPEG's SOF marker, or null when the bytes are not a JPEG. */
export function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

const thumb = (label) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="#2f5d3a"/><circle cx="150" cy="170" r="44" fill="#f5f4f1"/><text x="150" y="70" font-family="sans-serif" font-size="22" fill="#f5f4f1" text-anchor="middle">${label}</text></svg>`;

const stat = (type, value) => [
  { action_type: "link_click", value: "999" },
  { action_type: "purchase", value: String(value) },
  { action_type: "omni_purchase", value: String(value) },
];

export function start({ port = 0, fail = false } = {}) {
  const requests = [];
  // Instagram publishing state.
  const ig = { containers: new Map(), published: [], seq: 1000, quotaUsage: 3, deny: false, publishError: false, fetches: [] };
  const resetIg = () => Object.assign(ig, { containers: new Map(), published: [], seq: 1000, quotaUsage: 3, deny: false, publishError: false, fetches: [] });
  const readForm = (req) =>
    new Promise((resolve) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => resolve(new URLSearchParams(Buffer.concat(chunks).toString())));
    });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://mock");
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/__requests") return send(200, requests);
    if (url.pathname === "/__ig" && req.method === "GET") {
      return send(200, { containers: [...ig.containers.values()], published: ig.published, quotaUsage: ig.quotaUsage, fetches: ig.fetches });
    }
    if (url.pathname === "/__ig" && req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      if (body.reset) resetIg();
      for (const k of ["quotaUsage", "deny", "publishError"]) if (k in body) ig[k] = body[k];
      return send(200, { ok: true });
    }
    if (url.pathname === "/thumb/avatar.svg") {
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      return res.end(thumb("HTG"));
    }
    const thumbMatch = /^\/thumb\/(\d+)\.svg$/.exec(url.pathname);
    if (thumbMatch) {
      const ad = ADS.find((a) => a.id === thumbMatch[1]);
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      return res.end(thumb(ad ? ad.name.split(" ")[0] : "Ad"));
    }
    const form = req.method === "POST" ? await readForm(req) : null;
    const param = (k) => (form ? form.get(k) : url.searchParams.get(k));
    requests.push({ method: req.method, path: url.pathname, level: url.searchParams.get("level"), token: param("access_token") ? "present" : "missing" });

    if (fail || param("access_token") !== ACCESS_TOKEN) {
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

    // ---------------------------------------------------------------- Instagram publishing
    const igError = (status, code, subcode, message) => send(status, { error: { message, type: "OAuthException", code, error_subcode: subcode, fbtrace_id: "e2eTrace" } });
    if (path === "me/accounts" && req.method === "GET") {
      return send(200, {
        data: [
          { id: "100000000000002", name: "HTG e2e other page" },
          {
            id: PAGE_ID,
            name: "HTG e2e page",
            instagram_business_account: { id: IG_USER_ID, username: IG_USERNAME, profile_picture_url: `http://${req.headers.host}/thumb/avatar.svg` },
          },
        ],
      });
    }
    if (path === IG_USER_ID && req.method === "GET") return send(200, { id: IG_USER_ID, username: IG_USERNAME });
    if (path === `${IG_USER_ID}/content_publishing_limit`) {
      if (ig.deny) return igError(403, 10, undefined, "(#10) Application does not have permission for this action");
      return send(200, { data: [{ quota_usage: ig.quotaUsage, config: { quota_total: 50, quota_duration: 86400 } }] });
    }
    if (path === `${IG_USER_ID}/media` && req.method === "POST") {
      const id = String(++ig.seq) + "0000000001";
      if (param("media_type") === "CAROUSEL") {
        const children = String(param("children") ?? "").split(",").filter(Boolean);
        if (children.length < 2 || children.length > 10 || !children.every((c) => ig.containers.get(c)?.carouselItem)) {
          return igError(400, 100, 2207028, "The carousel has too few or too many items");
        }
        ig.containers.set(id, { id, carousel: true, children, caption: param("caption") ?? "", status: "IN_PROGRESS", polls: 0 });
        return send(200, { id });
      }
      const imageUrl = param("image_url");
      let bytes = null;
      try {
        const r = await fetch(imageUrl);
        bytes = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
      } catch {
        bytes = null;
      }
      if (!bytes) return igError(400, 9004, 2207052, "Media could not be fetched from this uri");
      const size = jpegSize(bytes);
      ig.fetches.push({ url: imageUrl, bytes: bytes.length, ...(size ?? {}), jpeg: Boolean(size) });
      if (!size) return igError(400, 36001, 2207005, "The image format is not supported");
      const ratio = size.width / size.height;
      if (ratio < 0.8 - 1e-9 || ratio > 1.91 + 1e-9) return igError(400, 36003, 2207009, "The aspect ratio is not supported");
      if (bytes.length > 8 * 1024 * 1024) return igError(400, 36000, 2207004, "The image is too large");
      const carouselItem = param("is_carousel_item") === "true";
      ig.containers.set(id, { id, carouselItem, caption: param("caption") ?? null, width: size.width, height: size.height, status: "IN_PROGRESS", polls: 0 });
      return send(200, { id });
    }
    if (path === `${IG_USER_ID}/media_publish` && req.method === "POST") {
      const c = ig.containers.get(String(param("creation_id")));
      if (!c) return igError(400, 24, 2207006, "The media was not found");
      if (c.status === "PUBLISHED") return igError(400, 24, 2207008, "The media has already been published");
      if (c.status !== "FINISHED") return igError(400, 9007, 2207027, "The media is not ready for publishing");
      if (ig.publishError) return igError(500, 1, 2207001, "An unknown error occurred");
      c.status = "PUBLISHED";
      const mediaId = `1790000000${ig.published.length + 1}`;
      const items = c.carousel ? c.children.map((ch) => ig.containers.get(ch)) : [c];
      ig.published.push({ mediaId, container: c.id, carousel: Boolean(c.carousel), caption: c.caption, images: items.map((i) => ({ width: i.width, height: i.height })) });
      ig.quotaUsage += 1;
      return send(200, { id: mediaId });
    }
    const container = ig.containers.get(path);
    if (container && req.method === "GET") {
      // Processing takes one status check, like a quick image upload.
      if (container.status === "IN_PROGRESS" && container.polls++ >= 1) container.status = "FINISHED";
      return send(200, { id: container.id, status_code: container.status, status: container.status === "FINISHED" ? "Finished: Media container is ready to be published" : "In progress" });
    }
    const media = ig.published.find((p) => p.mediaId === path);
    if (media && req.method === "GET") return send(200, { id: media.mediaId, permalink: `https://www.instagram.com/p/E2E${media.mediaId.slice(-3)}/` });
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
      resolve({ url: `http://127.0.0.1:${actual}`, requests, ig, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const s = await start({ port: Number(process.env.MOCK_META_PORT ?? 8789), fail: process.env.MOCK_META_FAIL === "1" });
  console.log(`mock-meta listening on ${s.url}`);
}
