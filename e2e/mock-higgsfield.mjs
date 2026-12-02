// Fake Higgsfield API for the e2e run. The app reaches it via HIGGSFIELD_API_BASE_URL.
// Shapes follow docs.higgsfield.ai: POST /{model} -> { status: "queued", request_id },
// GET /requests/{id}/status -> queued | in_progress | completed (images[].url) | failed | nsfw,
// POST /estimate/{model} -> { usd }.
import http from "node:http";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

export async function start({ port = 0, key = "e2e-key", secret = "e2e-secret" } = {}) {
  const requests = [];
  const jobs = new Map(); // id -> { polls, body }
  const deleted = new Set();
  // Just enough of an MP4 for the app's content check: an ftyp box, then padding.
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypisom"), Buffer.alloc(4), Buffer.from("isomiso2avc1mp41"), Buffer.alloc(2048)]);
  // Test controls: the next jobs end as "nsfw", and how many polls a job stays in progress.
  let outcome = "completed";
  let pollsBeforeDone = 1;
  const png = await sharp({
    create: { width: 768, height: 512, channels: 3, background: { r: 46, g: 92, b: 64 } },
  })
    .png()
    .toBuffer();

  let base = "";
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url, "http://mock");
      const p = url.pathname;
      const send = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (p === "/__requests") return send(200, requests);
      if (p === "/__reset") {
        requests.length = 0;
        jobs.clear();
        deleted.clear();
        outcome = "completed";
        pollsBeforeDone = 1;
        return send(200, { ok: true });
      }
      // Test control: register a finished request, as if the app had generated it earlier.
      if (p === "/__job") {
        jobs.set(url.searchParams.get("id"), { polls: 99, body: null, outcome: "completed" });
        return send(200, { ok: true });
      }
      if (p === "/__outcome") {
        outcome = url.searchParams.get("status") ?? "completed";
        if (url.searchParams.has("polls")) pollsBeforeDone = Number(url.searchParams.get("polls"));
        return send(200, { outcome, pollsBeforeDone });
      }
      // Library links: public CDN-style files a teammate might paste (a PNG, a small MP4, and a web page).
      const lib = /^\/library\/[A-Za-z0-9_-]+\.(png|mp4|html)$/.exec(p);
      if (lib && req.method === "GET") {
        const [type, body] =
          lib[1] === "png" ? ["image/png", png] : lib[1] === "mp4" ? ["video/mp4", mp4] : ["text/html", Buffer.from("<!doctype html><p>hi</p>")];
        res.writeHead(200, { "Content-Type": type, "Content-Length": body.length });
        return res.end(body);
      }
      // A redirect off Higgsfield, which the app must refuse to follow.
      if (p === "/library/elsewhere" && req.method === "GET") {
        res.writeHead(302, { Location: "https://example.com/x.png" });
        return res.end();
      }
      // Result files are public CDN-style URLs: no auth.
      const file = /^\/files\/([A-Za-z0-9_-]+)\.png$/.exec(p);
      if (file && req.method === "GET") {
        if (!jobs.has(file[1])) return send(404, { detail: "Not found" });
        res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length });
        return res.end(png);
      }

      let body = null;
      try {
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
      } catch {
        return send(400, { detail: "Invalid JSON" });
      }
      // Record without the credentials.
      const auth = String(req.headers.authorization ?? "");
      requests.push({ method: req.method, path: p, auth: auth ? "present" : "missing", body });
      if (auth !== `Key ${key}:${secret}`) return send(401, { detail: "Invalid credentials" });

      if (p === "/estimate/z-image/turbo" && req.method === "POST") return send(200, { usd: "0.012" });
      if (p === "/z-image/turbo" && req.method === "POST") {
        if (!body || typeof body.prompt !== "string" || body.prompt.length < 1 || body.prompt.length > 800) {
          return send(422, { detail: [{ loc: ["body", "prompt"], msg: "invalid prompt" }] });
        }
        const id = crypto.randomUUID();
        jobs.set(id, { polls: 0, body, outcome });
        return send(200, {
          status: "queued",
          request_id: id,
          status_url: `${base}/requests/${id}/status`,
          cancel_url: `${base}/requests/${id}/cancel`,
        });
      }
      // DELETE /requests/{id}: removes the request's files now; repeatable; 404 for unknown ids.
      const del = /^\/requests\/([A-Za-z0-9_-]+)$/.exec(p);
      if (del && req.method === "DELETE") {
        if (!jobs.has(del[1]) && !deleted.has(del[1])) return send(404, { detail: "Request not found" });
        jobs.delete(del[1]);
        deleted.add(del[1]);
        return send(200, { request_id: del[1], status: "deleted" });
      }
      const status = /^\/requests\/([A-Za-z0-9_-]+)\/status$/.exec(p);
      if (status && req.method === "GET") {
        const job = jobs.get(status[1]);
        if (!job) return send(404, { detail: "Request not found" });
        job.polls += 1;
        if (job.polls <= pollsBeforeDone) return send(200, { status: "in_progress", request_id: status[1] });
        if (job.outcome === "nsfw") return send(200, { status: "nsfw", request_id: status[1] });
        if (job.outcome === "failed") return send(200, { status: "failed", request_id: status[1], error: "Generation failed" });
        return send(200, {
          status: "completed",
          request_id: status[1],
          images: [{ url: `${base}/files/${status[1]}.png` }],
          expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
        });
      }
      return send(404, { detail: "Not found" });
    });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: actual } = server.address();
      base = `http://127.0.0.1:${actual}`;
      resolve({ url: base, key, secret, requests, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const s = await start({ port: Number(process.env.MOCK_HIGGSFIELD_PORT ?? 8790) });
  console.log(`mock-higgsfield listening on ${s.url}`);
}
