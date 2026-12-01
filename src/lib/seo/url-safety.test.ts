import { describe, expect, it } from "vitest";
import { readSeoConfig } from "./config";
import { checkResolvesPublic, checkUrlShape, isPrivateAddress, safeFetch } from "./url-safety";

const publicLookup = async () => [{ address: "93.184.216.34" }];

describe("checkUrlShape", () => {
  it("accepts public https addresses", () => {
    expect(checkUrlShape("https://www.example.com/products/x").ok).toBe(true);
    expect(checkUrlShape("https://example.com:443/").ok).toBe(true);
  });

  it.each([
    ["http://example.com/", /https/],
    ["ftp://example.com/", /https/],
    ["https://example.com:8443/", /port/],
    ["https://user:pw@example.com/", /user name/],
    ["https://127.0.0.1/", /IP/],
    ["https://10.0.0.5/", /IP/],
    ["https://2130706433/", /IP/], // decimal spelling of 127.0.0.1
    ["https://0x7f.1/", /IP/],
    ["https://[::1]/", /IP/],
    ["https://[::ffff:169.254.169.254]/", /IP/],
    ["https://localhost/", /public/],
    ["https://shop.local/", /public/],
    ["https://metadata.google.internal/", /public/],
    ["https://intranet/", /public/],
    ["not a url", /valid/],
  ])("refuses %s", (url, reason) => {
    const r = checkUrlShape(url);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(reason);
  });

  it("allows loopback (and http) only in local test mode", () => {
    expect(checkUrlShape("http://127.0.0.1:4000/", { allowLocal: true }).ok).toBe(true);
    expect(checkUrlShape("http://localhost:4000/", { allowLocal: true }).ok).toBe(true);
    expect(checkUrlShape("http://127.0.0.1:4000/").ok).toBe(false);
    // Local mode doesn't open up other private hosts or plain http elsewhere.
    expect(checkUrlShape("https://192.168.1.10/", { allowLocal: true }).ok).toBe(false);
    expect(checkUrlShape("http://example.com/", { allowLocal: true }).ok).toBe(false);
  });
});

describe("isPrivateAddress", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "garbage"])(
    "%s is private",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );
  it.each(["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::1111"])("%s is public", (ip) => expect(isPrivateAddress(ip)).toBe(false));
});

describe("checkResolvesPublic", () => {
  it("refuses hosts that resolve to private addresses (DNS tricks)", async () => {
    const url = new URL("https://sneaky.example.com/");
    expect(await checkResolvesPublic(url, { lookup: async () => [{ address: "127.0.0.1" }] })).toMatch(/private/);
    expect(await checkResolvesPublic(url, { lookup: async () => [{ address: "93.184.216.34" }, { address: "10.0.0.1" }] })).toMatch(/private/);
    expect(await checkResolvesPublic(url, { lookup: async () => { throw new Error("ENOTFOUND"); } })).toMatch(/could not be found/);
    expect(await checkResolvesPublic(url, { lookup: publicLookup })).toBeNull();
  });
});

function fakeFetch(routes: Record<string, () => Response>) {
  const calls: string[] = [];
  const impl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const r = routes[url];
    if (!r) return new Response("nope", { status: 404, headers: { "content-type": "text/html" } });
    return r();
  }) as typeof fetch;
  return { impl, calls };
}
const redirect = (to: string, status = 301) => () => new Response(null, { status, headers: { location: to } });
const html = (body: string, status = 200) => () => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });

describe("safeFetch", () => {
  it("follows same-origin redirects and records the chain", async () => {
    const f = fakeFetch({
      "https://shop.example.com/a": redirect("/b"),
      "https://shop.example.com/b": redirect("https://shop.example.com/c", 302),
      "https://shop.example.com/c": html("<title>C</title>"),
    });
    const r = await safeFetch("https://shop.example.com/a", { sameOrigin: "https://shop.example.com", fetchImpl: f.impl, lookup: publicLookup });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.finalUrl).toBe("https://shop.example.com/c");
      expect(r.redirects.map((h) => h.status)).toEqual([301, 302]);
      expect(r.body).toContain("<title>C</title>");
    }
  });

  it("never follows a redirect to another origin, to http, or to a private address", async () => {
    for (const target of ["https://evil.example.net/", "http://shop.example.com/x", "https://169.254.169.254/latest/meta-data/", "http://127.0.0.1:8080/"]) {
      const f = fakeFetch({ "https://shop.example.com/a": redirect(target) });
      const r = await safeFetch("https://shop.example.com/a", { sameOrigin: "https://shop.example.com", fetchImpl: f.impl, lookup: publicLookup });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.refused).toBe(true);
      expect(f.calls).toEqual(["https://shop.example.com/a"]);
    }
  });

  it("for backlinks: allows other public https hosts but refuses scheme changes and private hops", async () => {
    const ok = fakeFetch({ "https://news.example.com/a": redirect("https://www.news.example.com/a"), "https://www.news.example.com/a": html("ok") });
    expect((await safeFetch("https://news.example.com/a", { fetchImpl: ok.impl, lookup: publicLookup })).ok).toBe(true);
    const downgrade = fakeFetch({ "https://news.example.com/a": redirect("http://news.example.com/a") });
    expect((await safeFetch("https://news.example.com/a", { fetchImpl: downgrade.impl, lookup: publicLookup })).ok).toBe(false);
    const rebind = fakeFetch({ "https://news.example.com/a": html("x") });
    const r = await safeFetch("https://news.example.com/a", { fetchImpl: rebind.impl, lookup: async () => [{ address: "10.0.0.7" }] });
    expect(r.ok).toBe(false);
    expect(rebind.calls).toEqual([]);
  });

  it("caps the body size and reads only the asked-for content types", async () => {
    const big = "x".repeat(5000);
    const f = fakeFetch({
      "https://shop.example.com/big": html(big),
      "https://shop.example.com/img": () => new Response("binary", { headers: { "content-type": "image/png" } }),
    });
    const r = await safeFetch("https://shop.example.com/big", { fetchImpl: f.impl, lookup: publicLookup, maxBytes: 1000 });
    expect(r.ok && r.body?.length).toBe(1000);
    expect(r.ok && r.truncated).toBe(true);
    const img = await safeFetch("https://shop.example.com/img", { fetchImpl: f.impl, lookup: publicLookup });
    expect(img.ok && img.body).toBeNull();
  });

  it("stops after too many redirects", async () => {
    const f = fakeFetch({ "https://shop.example.com/a": redirect("/a") });
    const r = await safeFetch("https://shop.example.com/a", { fetchImpl: f.impl, lookup: publicLookup, maxRedirects: 3 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/too many/);
  });
});

describe("readSeoConfig", () => {
  it("reports missing and invalid site URLs", () => {
    expect(readSeoConfig({})).toMatchObject({ ok: false, reason: "missing" });
    expect(readSeoConfig({ SEO_SITE_URL: "http://example.com" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(readSeoConfig({ SEO_SITE_URL: "https://192.168.0.2" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(readSeoConfig({ SEO_SITE_URL: "http://127.0.0.1:3000" })).toMatchObject({ ok: false });
  });

  it("normalises the address and clamps the page limit", () => {
    expect(readSeoConfig({ SEO_SITE_URL: "https://www.example.com/some/path" })).toMatchObject({
      ok: true,
      siteUrl: "https://www.example.com/",
      origin: "https://www.example.com",
      maxPages: 40,
    });
    expect(readSeoConfig({ SEO_SITE_URL: "https://example.com", SEO_MAX_PAGES: "999" })).toMatchObject({ maxPages: 150 });
    expect(readSeoConfig({ SEO_SITE_URL: "https://example.com", SEO_MAX_PAGES: "nope" })).toMatchObject({ maxPages: 40 });
    expect(readSeoConfig({ SEO_SITE_URL: "http://127.0.0.1:3000", SEO_ALLOW_LOCAL: "1" })).toMatchObject({ ok: true, allowLocal: true, stepMs: 30_000 });
    expect(readSeoConfig({ SEO_SITE_URL: "https://example.com", SEO_STEP_SECONDS: "1" })).toMatchObject({ stepMs: 2000 });
    expect(readSeoConfig({ SEO_SITE_URL: "https://example.com", SEO_STEP_SECONDS: "90" })).toMatchObject({ stepMs: 30_000 });
  });
});
