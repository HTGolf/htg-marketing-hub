import { describe, expect, it } from "vitest";
import { readSeoConfig } from "./config";
import { finalizeAudit, initialState, runStep } from "./crawl";
import { checkStorefrontAccess, isPasswordPage, readStorefrontPassword, stopCodeOf, STOP_MESSAGES } from "./storefront";
import { CookieJar, safeFetch } from "./url-safety";

const ORIGIN = "https://shop.example.com";
const PASSWORD = "unit-test-storefront-pw";
const DIGEST = "digest-cookie-value-123";
const publicLookup = async () => [{ address: "93.184.216.34" }];

const cfgResult = readSeoConfig({ SEO_SITE_URL: ORIGIN, SEO_MAX_PAGES: "5" });
if (!cfgResult.ok) throw new Error("config");
const cfg = cfgResult;

interface Call {
  url: string;
  method: string;
  cookie: string | null;
  body: string | null;
}

const PASSWORD_HTML = `<!doctype html><html><head><meta name="robots" content="noindex,nofollow"><title>Opening soon</title></head><body>
<form method="post" action="/password" id="login_form" accept-charset="UTF-8"><input type="hidden" name="form_type" value="storefront_password" /><input type="hidden" name="utf8" value="✓" />
<input type="password" name="password"><button>Enter</button></form></body></html>`;
const page = (title: string, links: string[] = [], noindex = true) =>
  `<!doctype html><html lang="en"><head><title>${title}</title>${noindex ? '<meta name="robots" content="noindex">' : ""}<meta name="viewport" content="width=device-width"></head><body><h1>${title}</h1>${links.map((l) => `<a href="${l}">x</a>`).join("")}</body></html>`;

/**
 * A fake password-protected Shopify storefront. `accept` is the password it takes; `postLocation` is where the
 * sign-in reply redirects; `locked: false` makes it a launched store.
 */
function fakeShop({ accept = PASSWORD, postLocation = "/", locked = true }: { accept?: string; postLocation?: string; locked?: boolean } = {}) {
  const calls: Call[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const cookie = headers.get("cookie");
    const method = init?.method ?? "GET";
    calls.push({ url: url.href, method, cookie, body: typeof init?.body === "string" ? init.body : null });
    if (url.origin !== ORIGIN) return new Response("elsewhere", { status: 200, headers: { "content-type": "text/html" } });
    const signedIn = Boolean(cookie?.includes(`storefront_digest=${DIGEST}`));
    const htmlRes = (body: string, extra: Record<string, string> = {}) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", ...extra } });
    if (url.pathname === "/password" && method === "POST") {
      const form = new URLSearchParams(String(init?.body ?? ""));
      const ok = form.get("form_type") === "storefront_password" && form.get("utf8") === "✓" && form.get("password") === accept && Boolean(cookie?.includes("_shopify_essential=e1"));
      if (!ok) return htmlRes(PASSWORD_HTML);
      return new Response(null, { status: 302, headers: { location: postLocation, "set-cookie": `storefront_digest=${DIGEST}; path=/; secure; HttpOnly` } });
    }
    if (url.pathname === "/password") return htmlRes(PASSWORD_HTML, { "set-cookie": "_shopify_essential=e1; Path=/; Secure; HttpOnly; SameSite=Lax" });
    if (url.pathname === "/robots.txt") return new Response(locked ? "User-agent: *\nDisallow: /\n" : "User-agent: *\nDisallow: /cart\n", { headers: { "content-type": "text/plain" } });
    if (locked && !signedIn) return new Response(null, { status: 302, headers: { location: `${ORIGIN}/password` } });
    if (url.pathname === "/sitemap.xml") return new Response(null, { status: 302, headers: { location: "/password" } });
    if (url.pathname === "/") return htmlRes(page("Home", ["/products/a", "/away"], locked));
    if (url.pathname === "/products/a") return htmlRes(page("Product A", ["/"], locked));
    if (url.pathname === "/away") return new Response(null, { status: 301, headers: { location: "https://other.example.net/steal" } });
    return new Response("nope", { status: 404, headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  return { impl, calls };
}

describe("CookieJar", () => {
  it("keeps cookies for its own origin only and sends them nowhere else", () => {
    const jar = new CookieJar(ORIGIN);
    jar.store(new URL(`${ORIGIN}/password`), ["a=1; Path=/; Domain=example.com", "b=2; Secure"]);
    jar.store(new URL("https://other.example.net/"), ["evil=1"]);
    jar.store(new URL("https://www.shop.example.com/"), ["twin=1"]);
    expect(jar.names()).toEqual(["a", "b"]);
    expect(jar.header(new URL(`${ORIGIN}/any/path`))).toBe("a=1; b=2");
    expect(jar.header(new URL("https://other.example.net/"))).toBeNull();
    expect(jar.header(new URL("https://example.com/"))).toBeNull(); // Domain attribute is ignored: host only
    expect(jar.header(new URL("https://www.shop.example.com/"))).toBeNull();
    expect(jar.header(new URL("http://shop.example.com/"))).toBeNull(); // another origin (scheme)
    expect(jar.header(new URL("https://shop.example.com:8443/"))).toBeNull(); // another origin (port)
  });

  it("never sends cookies over plain http except to loopback in local test mode, and keeps Secure cookies to https", () => {
    const remote = new CookieJar("http://shop.example.com");
    remote.store(new URL("http://shop.example.com/"), ["a=1"], { allowLocal: true });
    expect(remote.size).toBe(0);
    const local = new CookieJar("http://127.0.0.1:4555");
    local.store(new URL("http://127.0.0.1:4555/"), ["a=1", "s=2; Secure"], { allowLocal: true });
    expect(local.header(new URL("http://127.0.0.1:4555/x"), { allowLocal: true })).toBe("a=1");
    expect(local.header(new URL("http://127.0.0.1:4555/x"))).toBeNull(); // local mode off
  });

  it("replaces, expires and deletes cookies, and ignores malformed ones", () => {
    const jar = new CookieJar(ORIGIN);
    const u = new URL(ORIGIN);
    jar.store(u, ["a=1", "b=2", "c=3", "=nameless", "bad name=1", "noequals"]);
    jar.store(u, ["a=9", "b=; Max-Age=0", "c=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT"]);
    expect(jar.header(u)).toBe("a=9");
  });
});

describe("safeFetch with cookies and a form", () => {
  it("posts the form once and never sends it, or the cookies, to a redirect target", async () => {
    const shop = fakeShop({ postLocation: "https://other.example.net/after" });
    const jar = new CookieJar(ORIGIN);
    jar.store(new URL(ORIGIN), ["_shopify_essential=e1"]);
    // Followed redirects: the hop leaves the origin and is refused before any request.
    const followed = await safeFetch(`${ORIGIN}/password`, {
      method: "POST",
      form: { form_type: "storefront_password", utf8: "✓", password: PASSWORD },
      cookies: jar,
      sameOrigin: ORIGIN,
      fetchImpl: shop.impl,
      lookup: publicLookup,
    });
    expect(followed.ok).toBe(false);
    // Not followed: the reply is returned as is.
    const notFollowed = await safeFetch(`${ORIGIN}/password`, {
      method: "POST",
      form: { form_type: "storefront_password", utf8: "✓", password: PASSWORD },
      cookies: jar,
      sameOrigin: ORIGIN,
      followRedirects: false,
      fetchImpl: shop.impl,
      lookup: publicLookup,
    });
    expect(notFollowed.ok && notFollowed.status).toBe(302);
    expect(notFollowed.ok && notFollowed.location).toBe("https://other.example.net/after");
    expect(shop.calls.every((c) => c.url.startsWith(ORIGIN))).toBe(true);
    expect(shop.calls.map((c) => c.method)).toEqual(["POST", "POST"]);
  });

  it("drops the form and switches to GET on a followed same-origin redirect", async () => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? "GET", body: init?.body ?? null });
      if (String(input).endsWith("/password")) return new Response(null, { status: 302, headers: { location: "/" } });
      return new Response("<p>home</p>", { headers: { "content-type": "text/html" } });
    }) as typeof fetch;
    await safeFetch(`${ORIGIN}/password`, { method: "POST", form: { password: PASSWORD }, sameOrigin: ORIGIN, fetchImpl: impl, lookup: publicLookup });
    expect(calls).toEqual([
      { url: `${ORIGIN}/password`, method: "POST", body: `password=${PASSWORD}` },
      { url: `${ORIGIN}/`, method: "GET", body: null },
    ]);
  });

  it("does not send cookies when a redirect leaves the origin even without sameOrigin", async () => {
    const jar = new CookieJar(ORIGIN);
    jar.store(new URL(ORIGIN), ["storefront_digest=secret"]);
    const seen: (string | null)[] = [];
    const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get("cookie"));
      if (String(input).startsWith(ORIGIN)) return new Response(null, { status: 302, headers: { location: "https://news.example.org/" } });
      return new Response("ok", { headers: { "content-type": "text/html" } });
    }) as typeof fetch;
    await safeFetch(`${ORIGIN}/`, { cookies: jar, fetchImpl: impl, lookup: publicLookup });
    expect(seen).toEqual(["storefront_digest=secret", null]);
  });
});

describe("storefront password", () => {
  it("reads the password from the server environment only when set", () => {
    expect(readStorefrontPassword({})).toBeNull();
    expect(readStorefrontPassword({ SEO_STOREFRONT_PASSWORD: "  " })).toBeNull();
    expect(readStorefrontPassword({ SEO_STOREFRONT_PASSWORD: "pw" })).toBe("pw");
  });

  it("recognises the password page by its address or its form", () => {
    expect(isPasswordPage(`${ORIGIN}/password`, null)).toBe(true);
    expect(isPasswordPage(`${ORIGIN}/`, PASSWORD_HTML)).toBe(true);
    expect(isPasswordPage(`${ORIGIN}/`, `<input name="form_type" type="hidden" value="storefront_password">`)).toBe(true);
    expect(isPasswordPage(`${ORIGIN}/`, page("Home"))).toBe(false);
    expect(isPasswordPage(`${ORIGIN}/pages/password-tips`, "<p>storefront_password</p>")).toBe(false);
  });

  it("a launched store is left alone: one request, no cookies, no password sent", async () => {
    const shop = fakeShop({ locked: false });
    const r = await checkStorefrontAccess(cfg, { fetchImpl: shop.impl, lookup: publicLookup, password: PASSWORD });
    expect(r.kind).toBe("open");
    expect(shop.calls.map((c) => `${c.method} ${c.url}`)).toEqual([`GET ${ORIGIN}/`]);
  });

  it("stops when the store is locked and no password is set", async () => {
    const shop = fakeShop();
    const r = await checkStorefrontAccess(cfg, { fetchImpl: shop.impl, lookup: publicLookup, password: null });
    expect(r).toEqual({ kind: "stop", code: "password_needed" });
    expect(shop.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("reports a password that isn't accepted", async () => {
    const shop = fakeShop({ accept: "something-else" });
    const r = await checkStorefrontAccess(cfg, { fetchImpl: shop.impl, lookup: publicLookup, password: PASSWORD });
    expect(r).toEqual({ kind: "stop", code: "password_rejected" });
  });

  it("signs in like a visitor: collects cookies, posts the form to /password, confirms the home page", async () => {
    const shop = fakeShop();
    const r = await checkStorefrontAccess(cfg, { fetchImpl: shop.impl, lookup: publicLookup, password: PASSWORD });
    expect(r.kind).toBe("signed_in");
    expect(shop.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(["GET /", "GET /password", "POST /password", "GET /"]);
    const post = shop.calls[2];
    expect(Object.fromEntries(new URLSearchParams(post.body!))).toEqual({ form_type: "storefront_password", utf8: "✓", password: PASSWORD });
    expect(post.cookie).toBe("_shopify_essential=e1");
    expect(shop.calls[3].cookie).toContain(`storefront_digest=${DIGEST}`);
    // The password only ever goes in that one POST body.
    expect(shop.calls.filter((c) => JSON.stringify(c).includes(PASSWORD))).toEqual([post]);
  });

  it("never requests the sign-in reply's redirect target, even on another host", async () => {
    const shop = fakeShop({ postLocation: "https://other.example.net/collect" });
    const r = await checkStorefrontAccess(cfg, { fetchImpl: shop.impl, lookup: publicLookup, password: PASSWORD });
    expect(r.kind).toBe("signed_in");
    expect(shop.calls.every((c) => new URL(c.url).origin === ORIGIN)).toBe(true);
  });

  it("refuses an http storefront outside local test mode before sending anything", async () => {
    const httpCfg = { ...cfg, siteUrl: "http://shop.example.com/", origin: "http://shop.example.com" };
    const shop = fakeShop();
    const r = await checkStorefrontAccess(httpCfg, { fetchImpl: shop.impl, lookup: publicLookup, password: PASSWORD });
    expect(r.kind).toBe("open");
    expect(shop.calls).toEqual([]);
  });

  it("maps saved errors back to their stop", () => {
    expect(stopCodeOf(STOP_MESSAGES.password_needed)).toBe("password_needed");
    expect(stopCodeOf(STOP_MESSAGES.password_rejected)).toBe("password_rejected");
    expect(stopCodeOf("Something else")).toBeNull();
    expect(stopCodeOf(null)).toBeNull();
  });
});

describe("pre-launch audit", () => {
  const steps = async (shopImpl: typeof fetch, password: string | null) => {
    let state = initialState();
    let clock = 0;
    const saved: string[] = [];
    for (let i = 0; i < 20 && state.phase !== "finalize" && !state.stop; i++) {
      state = await runStep(state, cfg, { fetchImpl: shopImpl, lookup: publicLookup, password, now: () => (clock += 1000), budgetMs: 2500, timeoutMs: 1000 });
      const json = JSON.stringify(state);
      saved.push(json);
      state = JSON.parse(json);
    }
    return { state, saved };
  };

  it("stops before auditing anything when the password is needed or refused", async () => {
    const needed = fakeShop();
    const a = await steps(needed.impl, null);
    expect(a.state.stop).toBe("password_needed");
    expect(a.state.site).toBeNull();
    expect(needed.calls.map((c) => new URL(c.url).pathname)).toEqual(["/", "/password"]);
    const refused = fakeShop({ accept: "other" });
    expect((await steps(refused.impl, PASSWORD)).state.stop).toBe("password_rejected");
  });

  it("signs in again every step, never saves the password or cookies, and marks password-caused findings as expected", async () => {
    const shop = fakeShop();
    const { state, saved } = await steps(shop.impl, PASSWORD);
    expect(state.phase).toBe("finalize");
    expect(state.prelaunch).toBe(true);
    expect(saved.length).toBeGreaterThan(1);
    for (const json of saved) {
      expect(json).not.toContain(PASSWORD);
      expect(json).not.toContain(DIGEST);
      expect(json).not.toContain("_shopify_essential");
    }
    // One sign-in (POST) per step.
    expect(shop.calls.filter((c) => c.method === "POST")).toHaveLength(saved.length);
    // Real pages were audited (robots.txt "Disallow: /" is the password's, so it was not obeyed), never off-site.
    expect(state.pages.map((p) => new URL(p.url).pathname)).toEqual(expect.arrayContaining(["/", "/products/a"]));
    expect(state.pages.find((p) => p.url === `${ORIGIN}/`)!.title).toBe("Home");
    // Only the http and www probes leave the origin (by design), and they carry no cookie; /away is never followed.
    const elsewhere = shop.calls.filter((c) => new URL(c.url).origin !== ORIGIN);
    expect(elsewhere.map((c) => c.url).sort()).toEqual(["http://shop.example.com/", "https://www.shop.example.com/"]);
    for (const c of elsewhere) expect(c.cookie).toBeNull();
    // Every crawl request after sign-in carried the session cookie.
    const crawl = shop.calls.filter((c) => c.method === "GET" && ["/products/a", "/sitemap.xml", "/llms.txt"].includes(new URL(c.url).pathname));
    expect(crawl.length).toBeGreaterThan(0);
    for (const c of crawl) expect(c.cookie).toContain(`storefront_digest=${DIGEST}`);

    const { issues, summary, site } = finalizeAudit(state);
    expect(summary.prelaunch).toBe(true);
    expect(site.storefront).toBe("prelaunch");
    const expected = issues.filter((i) => i.expected).map((i) => i.code).sort();
    expect(expected).toEqual(["ai_crawlers_blocked", "home_noindex", "noindex", "robots_blocks_all", "sitemap_missing"]);
    for (const i of issues.filter((x) => x.expected)) expect(i.points).toBe(0);
    expect(summary.expected).toBe(expected.length);
    // Content checks still ran on the noindexed pages.
    expect(issues.some((i) => i.code === "title_length" && !i.expected)).toBe(true);
    expect(issues.at(-1)!.expected).toBe(true);
  });

  it("a launched store audits exactly as before, with no sign-in and no pre-launch flag", async () => {
    const shop = fakeShop({ locked: false });
    const { state } = await steps(shop.impl, PASSWORD);
    expect(state.prelaunch).toBeUndefined();
    expect(shop.calls.some((c) => c.method === "POST" || c.cookie)).toBe(false);
    expect(shop.calls.some((c) => new URL(c.url).pathname === "/cart")).toBe(false);
    const { issues, summary } = finalizeAudit(state);
    expect(summary.prelaunch).toBeUndefined();
    expect(issues.some((i) => i.expected)).toBe(false);
  });
});
