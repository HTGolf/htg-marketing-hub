import { describe, expect, it } from "vitest";
import { getImageProvider, imageProviderStatus, fetchFinishedImage } from "./index";
import { authHeaders, createHiggsfieldProvider, isAllowedResultUrl, readHiggsfieldConfig, requestBody } from "./higgsfield";

const env = { HIGGSFIELD_API_KEY: "kid", HIGGSFIELD_API_SECRET: "ksecret" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function fakeFetch(routes: Record<string, (init?: RequestInit) => Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const key = Object.keys(routes).find((k) => url.endsWith(k));
    if (!key) return new Response("not found", { status: 404 });
    return routes[key](init);
  }) as typeof fetch;
  return { fn, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("Higgsfield config", () => {
  it("is configured only with both key and secret", () => {
    expect(imageProviderStatus({})).toMatchObject({ configured: false, missing: ["HF_CREDENTIALS"] });
    expect(imageProviderStatus({ HIGGSFIELD_API_KEY: "k" })).toMatchObject({ configured: false, missing: ["HF_CREDENTIALS"] });
    expect(imageProviderStatus(env)).toMatchObject({ configured: true, provider: "higgsfield", missing: [] });
    expect(getImageProvider({})).toBeNull();
    expect(getImageProvider(env)?.id).toBe("higgsfield:z-image/turbo");
  });

  it("reads HF_CREDENTIALS (key-id:key-secret) first, like the official SDK", () => {
    expect(imageProviderStatus({ HF_CREDENTIALS: "kid:ksecret" })).toMatchObject({ configured: true, missing: [] });
    expect(readHiggsfieldConfig({ HF_CREDENTIALS: " kid:ksecret ", ...env })).toMatchObject({ apiKey: "kid", apiSecret: "ksecret" });
    expect(readHiggsfieldConfig({ HF_CREDENTIALS: "new:pair", ...env })).toMatchObject({ apiKey: "new", apiSecret: "pair" });
    for (const bad of ["kid", "kid:", ":ksecret", "a:b:c"]) {
      expect(imageProviderStatus({ HF_CREDENTIALS: bad })).toMatchObject({ configured: false, missing: ["HF_CREDENTIALS"] });
    }
    // A malformed HF_CREDENTIALS is not silently overridden by the older pair.
    expect(imageProviderStatus({ HF_CREDENTIALS: "kid", ...env }).configured).toBe(false);
  });

  it("reads defaults and overrides", () => {
    const d = readHiggsfieldConfig(env);
    expect(d).toMatchObject({ baseUrl: "https://api.higgsfield.ai", authStyle: "authorization", endpoint: "z-image/turbo", fallbackPriceUsd: 0.1 });
    const o = readHiggsfieldConfig({
      ...env,
      HIGGSFIELD_API_BASE_URL: "http://127.0.0.1:9/",
      HIGGSFIELD_AUTH_STYLE: "legacy",
      HIGGSFIELD_IMAGE_ENDPOINT: "/higgsfield-ai/soul/standard/",
      HIGGSFIELD_PRICE_USD: "0.05",
      HIGGSFIELD_RESULT_HOSTS: "*.cloudfront.net, cdn.example.com",
    });
    expect(o).toMatchObject({ baseUrl: "http://127.0.0.1:9", authStyle: "legacy", endpoint: "higgsfield-ai/soul/standard", fallbackPriceUsd: 0.05 });
    expect(o.resultHosts).toEqual(["higgsfield.ai", "cloudfront.net", "cdn.example.com"]);
  });

  it("builds either auth header style", () => {
    expect(authHeaders(readHiggsfieldConfig(env))).toEqual({ Authorization: "Key kid:ksecret" });
    expect(authHeaders(readHiggsfieldConfig({ ...env, HIGGSFIELD_AUTH_STYLE: "legacy" }))).toEqual({ "hf-api-key": "kid", "hf-secret": "ksecret" });
  });

  it("builds the documented body per model", () => {
    expect(requestBody("z-image/turbo", { prompt: " p ", aspectRatio: "9:16" })).toEqual({
      prompt: "p",
      resolution: "1k",
      aspect_ratio: "9:16",
      prompt_extend: false,
    });
    expect(requestBody("z-image/turbo", { prompt: "x".repeat(900), aspectRatio: "1:1" }).prompt).toHaveLength(800);
    expect(requestBody("other/model", { prompt: "p", aspectRatio: "3:2" })).toEqual({ prompt: "p", aspect_ratio: "3:2" });
  });

  it("downloads results only from allowed hosts", () => {
    const cfg = readHiggsfieldConfig(env);
    expect(isAllowedResultUrl(cfg, "https://cdn.higgsfield.ai/out/a.png")).toBe(true);
    expect(isAllowedResultUrl(cfg, "https://higgsfield.ai/a.png")).toBe(true);
    expect(isAllowedResultUrl(cfg, "http://cdn.higgsfield.ai/a.png")).toBe(false);
    expect(isAllowedResultUrl(cfg, "https://evilhiggsfield.ai/a.png")).toBe(false);
    expect(isAllowedResultUrl(cfg, "https://higgsfield.ai.evil.com/a.png")).toBe(false);
    expect(isAllowedResultUrl(cfg, "https://user:pw@cdn.higgsfield.ai/a.png")).toBe(false);
    expect(isAllowedResultUrl(cfg, "http://169.254.169.254/latest")).toBe(false);
    expect(isAllowedResultUrl(cfg, "not a url")).toBe(false);
    const mock = readHiggsfieldConfig({ ...env, HIGGSFIELD_API_BASE_URL: "http://127.0.0.1:4321" });
    expect(isAllowedResultUrl(mock, "http://127.0.0.1:4321/files/a.png")).toBe(true);
    expect(isAllowedResultUrl(mock, "http://127.0.0.1:9999/files/a.png")).toBe(false);
  });
});

describe("Higgsfield provider", () => {
  const cfg = readHiggsfieldConfig({ ...env, HIGGSFIELD_API_BASE_URL: "https://api.test.higgsfield.ai" });

  it("submits, then polls queued, in progress and completed", async () => {
    let polls = 0;
    const { fn, calls } = fakeFetch({
      "/z-image/turbo": () => json({ status: "queued", request_id: "d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff" }),
      "/status": () => {
        polls += 1;
        if (polls === 1) return json({ status: "in_progress" });
        return json({ status: "completed", images: [{ url: "https://cdn.higgsfield.ai/r.png" }] });
      },
    });
    const p = createHiggsfieldProvider(cfg, fn);
    expect(await p.submit({ prompt: "a golfer", aspectRatio: "3:2" })).toEqual({ kind: "pending", jobId: "d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff" });
    expect(calls[0].url).toBe("https://api.test.higgsfield.ai/z-image/turbo");
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Key kid:ksecret");
    expect(await p.poll("d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff")).toEqual({ kind: "pending" });
    expect(await p.poll("d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff")).toEqual({ kind: "done", image: { url: "https://cdn.higgsfield.ai/r.png" } });
    expect(calls[1].url).toBe("https://api.test.higgsfield.ai/requests/d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff/status");
  });

  it("maps moderation, failure and unsafe job ids", async () => {
    const { fn } = fakeFetch({ "/status": () => json({ status: "nsfw" }) });
    const p = createHiggsfieldProvider(cfg, fn);
    expect(await p.poll("abc123")).toMatchObject({ kind: "failed", reason: "moderated" });
    expect(await p.poll("../../etc")).toMatchObject({ kind: "failed" });
  });

  it("turns HTTP errors into plain sentences", async () => {
    const { fn } = fakeFetch({ "/z-image/turbo": () => json({ detail: "bad key" }, 401) });
    const p = createHiggsfieldProvider(cfg, fn);
    await expect(p.submit({ prompt: "x", aspectRatio: "1:1" })).rejects.toThrow(/rejected its key/);
  });

  it("uses the estimate when it is sane, else the fallback price", async () => {
    const good = createHiggsfieldProvider(cfg, fakeFetch({ "/estimate/z-image/turbo": () => json({ usd: "0.012" }) }).fn);
    expect(await good.estimateUsd({ prompt: "x", aspectRatio: "1:1" })).toBe(0.012);
    const silly = createHiggsfieldProvider(cfg, fakeFetch({ "/estimate/z-image/turbo": () => json({ usd: "900" }) }).fn);
    expect(await silly.estimateUsd({ prompt: "x", aspectRatio: "1:1" })).toBe(0.1);
    const down = createHiggsfieldProvider(cfg, fakeFetch({}).fn);
    expect(await down.estimateUsd({ prompt: "x", aspectRatio: "1:1" })).toBe(0.1);
  });

  it("downloads a finished image, re-checking redirects and the content", async () => {
    const { fn } = fakeFetch({
      "/r.png": () => new Response(null, { status: 302, headers: { location: "https://files.higgsfield.ai/final.png" } }),
      "/final.png": () => new Response(PNG, { headers: { "content-type": "image/png" } }),
      "/evil.png": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/x" } }),
      "/page.png": () => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } }),
    });
    const p = createHiggsfieldProvider(cfg, fn);
    expect(await fetchFinishedImage(p, { url: "https://cdn.higgsfield.ai/r.png" }, fn)).toMatchObject({ type: "image/png" });
    await expect(fetchFinishedImage(p, { url: "https://cdn.higgsfield.ai/evil.png" }, fn)).rejects.toThrow(/unexpected place/);
    await expect(fetchFinishedImage(p, { url: "https://example.com/a.png" }, fn)).rejects.toThrow(/unexpected place/);
    await expect(fetchFinishedImage(p, { url: "https://cdn.higgsfield.ai/page.png" }, fn)).rejects.toThrow(/isn't a JPG/);
  });
});

describe("Higgsfield request delete", () => {
  it("calls DELETE /requests/{id} with the key and maps the answer", async () => {
    const { deleteHiggsfieldRequest } = await import("./higgsfield");
    const cfg = readHiggsfieldConfig({ HF_CREDENTIALS: "kid:ksecret" });
    const calls: { url: string; init?: RequestInit }[] = [];
    const answer = (status: number) =>
      (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        return new Response("{}", { status });
      }) as typeof fetch;
    const id = "3c90c3cc-0d44-4b50-8888-8dd25736052a";
    expect(await deleteHiggsfieldRequest(cfg, id, answer(200))).toBe("deleted");
    expect(calls[0].url).toBe(`https://api.higgsfield.ai/requests/${id}`);
    expect(calls[0].init?.method).toBe("DELETE");
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Key kid:ksecret");
    expect(await deleteHiggsfieldRequest(cfg, id, answer(404))).toBe("gone");
    expect(await deleteHiggsfieldRequest(cfg, id, answer(409))).toBe("failed");
    expect(await deleteHiggsfieldRequest(cfg, "../x", answer(200))).toBe("failed");
  });
});
