// Staying signed in: cookie attributes, browser restarts, token refresh (rotation with a reuse window, as in real
// Supabase), refresh outages, sign-out on another device, and the hub embedded in another site (the Shopify
// admin) with partitioned cookies. The mock's /__auth knobs make tokens near expiry and refreshes fail.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try {
    return req("playwright");
  } catch {
    const globalRoot = execSync("npm root -g").toString().trim();
    return createRequire(path.join(globalRoot, "noop.js"))("playwright");
  }
}
const { chromium } = loadPlaywright();

const BASE = process.env.E2E_BASE_URL;
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const SUPABASE = process.env.E2E_SUPABASE_URL;
const PARENT_PORT = Number(process.env.E2E_PARENT_PORT);
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "hotfix");
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, SUPABASE, PARENT_PORT })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });

const DAY = 24 * 60 * 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const authCfg = (body, clearLog = false) =>
  fetch(`${SUPABASE}/__auth${clearLog ? "?clearLog=1" : ""}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
const authLog = async () => (await (await fetch(`${SUPABASE}/__auth`)).json()).log.map((x) => `${x.kind}:${x.status}`);
const DEFAULTS = { accessTtl: 3600, reuseWindowMs: 10_000, failRefresh: 0, failStatus: 503 };

/** Parses Set-Cookie lines for Supabase auth cookies into { name, attrs: { lowercased: value|true } }. */
function authSetCookies(headersArray) {
  return headersArray
    .filter((h) => h.name.toLowerCase() === "set-cookie")
    .flatMap((h) => h.value.split("\n"))
    .map((line) => {
      const [nv, ...rest] = line.split(";").map((x) => x.trim());
      const attrs = Object.fromEntries(rest.map((a) => {
        const i = a.indexOf("=");
        return i < 0 ? [a.toLowerCase(), true] : [a.slice(0, i).toLowerCase(), a.slice(i + 1)];
      }));
      return { name: nv.slice(0, nv.indexOf("=")), value: nv.slice(nv.indexOf("=") + 1), attrs };
    })
    .filter((c) => /^sb-.+-auth-token/.test(c.name));
}

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await authCfg(DEFAULTS);
  await browser?.close();
});

async function newPage(ctxOpts = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...ctxOpts });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  return { context, page };
}

/** Signs in at top level; returns the auth Set-Cookie lines from the sign-in response. */
async function signIn(page) {
  const seen = [];
  const onResponse = async (r) => {
    if (r.request().method() === "POST" && new URL(r.url()).pathname === "/login") seen.push(...authSetCookies(await r.headersArray()));
  };
  page.on("response", onResponse);
  await page.goto(`${BASE}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL(`${BASE}/`), page.click("button:text('Sign in')")]);
  page.off("response", onResponse);
  return seen;
}
const onHome = async (page) => page.getByRole("heading", { name: "Home", exact: true }).waitFor({ timeout: 15000 });

test("auth: top-level sign-in sets a persistent Lax cookie and survives a browser restart", async () => {
  const { context, page } = await newPage();
  const cookies = await signIn(page);
  assert.ok(cookies.length >= 1, "sign-in set the auth cookie");
  for (const c of cookies.filter((c) => c.value !== "")) {
    assert.ok(Number(c.attrs["max-age"]) >= 30 * DAY, `${c.name} has a long Max-Age (${c.attrs["max-age"]})`);
    assert.ok(c.attrs.expires, `${c.name} has Expires`);
    assert.equal(String(c.attrs.samesite).toLowerCase(), "lax");
    assert.equal(c.attrs.path, "/");
    assert.equal(c.attrs.partitioned, undefined, "not partitioned at top level");
    assert.ok(c.value.length < 4000, "fits one cookie");
  }
  // Restart: a new browser context with only the cookies a browser keeps across a restart (session cookies dropped).
  const persisted = (await context.cookies()).filter((c) => c.expires !== -1);
  assert.ok(persisted.some((c) => c.name.startsWith("sb-")), "the auth cookie is persistent, not a session cookie");
  await context.close();
  const again = await newPage();
  await again.context.addCookies(persisted);
  await again.page.goto(`${BASE}/`);
  await onHome(again.page);
  assert.equal(new URL(again.page.url()).pathname, "/");
  await again.context.close();
});

test("auth: the framing policy allows only the hub, the Shopify admin and the store", async () => {
  const r = await fetch(`${BASE}/login`);
  const csp = r.headers.get("content-security-policy") ?? "";
  assert.match(csp, /frame-ancestors 'self' https:\/\/admin\.shopify\.com https:\/\/htg-e2e\.myshopify\.com/);
  assert.equal(r.headers.get("x-frame-options"), null, "no X-Frame-Options to block the admin");
});

test("auth: a token refreshed on the way to /login is kept, so a later reload stays signed in", async () => {
  // Access tokens inside the 90s refresh margin, and a short reuse window for rotated refresh tokens.
  await authCfg({ ...DEFAULTS, accessTtl: 95, reuseWindowMs: 3000 });
  const { context, page } = await newPage();
  await signIn(page);
  await page.waitForLoadState("networkidle");
  await sleep(6000);
  await authCfg({}, true);
  // A bookmark or home-screen icon that opens /login while signed in.
  const r = await page.request.get(`${BASE}/login`, { maxRedirects: 0 });
  assert.equal(r.status(), 307);
  const set = authSetCookies(r.headersArray());
  assert.ok(set.length > 0, "the redirect carries the refreshed cookie");
  for (const c of set.filter((c) => c.value !== "")) assert.ok(Number(c.attrs["max-age"]) >= 30 * DAY, "with its long Max-Age");
  await sleep(4000); // past the reuse window: the old refresh token would now end the session
  await page.goto(`${BASE}/`);
  await onHome(page);
  assert.ok(!(await authLog()).includes("refresh-reuse:400"), "no stale refresh token was reused");
  await context.close();
  await authCfg(DEFAULTS);
});

test("auth: an expired access token with parallel requests (page and prefetches) stays signed in", async () => {
  // 2s tokens are always inside the 90s refresh margin, so Server Components refresh too (see the outage test).
  await authCfg({ ...DEFAULTS, accessTtl: 2, reuseWindowMs: 120_000 });
  const { context, page } = await newPage();
  await signIn(page);
  await authCfg({ accessTtl: 3600 });
  await sleep(3000); // the access token is now expired
  const results = await Promise.all(
    ["/", "/items", "/calendar", "/brand"].map((p) => page.request.get(`${BASE}${p}`, { headers: { RSC: "1", "Next-Router-Prefetch": "1" } }).then((r) => r.status())),
  );
  assert.ok(results.every((s) => s === 200), `parallel requests all served: ${results}`);
  await page.reload();
  await onHome(page);
  const jar = (await context.cookies()).filter((c) => c.name.startsWith("sb-"));
  assert.ok(jar.length > 0 && jar.every((c) => c.expires - Date.now() / 1000 > 30 * DAY), "cookies persist with a long expiry");
  await context.close();
  await authCfg(DEFAULTS);
});

test("auth: a sign-in service outage during refresh keeps the session instead of signing out", async () => {
  await authCfg({ ...DEFAULTS, accessTtl: 95 });
  const { context, page } = await newPage();
  await signIn(page);
  await page.waitForLoadState("networkidle");
  await authCfg({ accessTtl: 3600, failRefresh: 1000, failStatus: 503 });
  await sleep(6000);
  // Access token still valid (a proactive refresh failed): the page is simply served.
  const ok = await page.goto(`${BASE}/items`, { timeout: 90000 });
  assert.equal(ok.status(), 200);
  await page.getByRole("heading", { name: "Items", exact: true }).waitFor();
  // Access token expired and Supabase down: a "reconnecting" page, never /login.
  // A 2s token is inside auth-js's 90s refresh margin even when brand new, so Server Components refresh it again
  // and cannot save the result (production tokens last an hour, so after the proxy's refresh they never do).
  // A long reuse window keeps those test-only rotations harmless.
  await authCfg({ failRefresh: 0, accessTtl: 2, reuseWindowMs: 120_000 });
  await page.goto(`${BASE}/`);
  await authCfg({ accessTtl: 3600, failRefresh: 1000 });
  await sleep(3000);
  const r = await page.goto(`${BASE}/items`, { timeout: 90000 });
  assert.equal(r.status(), 503);
  assert.equal(new URL(page.url()).pathname, "/items", "not sent to /login");
  assert.match(await page.locator("body").innerText(), /still signed in/);
  assert.ok((await context.cookies()).some((c) => c.name.startsWith("sb-") && c.value), "session cookie kept");
  // Stop the page's self-retry and let refreshes still retrying on the server run out (auth-js retries for up to
  // 30s): one that succeeded after the browser had gone would rotate the token without the browser seeing it.
  await page.goto("about:blank");
  await sleep(32_000);
  await authCfg({ failRefresh: 0 });
  const back = await page.goto(`${BASE}/items`);
  assert.equal(back.status(), 200, `signed in again once Supabase is back (${page.url()})`);
  await page.getByRole("heading", { name: "Items", exact: true }).waitFor();
  await context.close();
  await authCfg(DEFAULTS);
});

test("auth: signing out on one device leaves the other signed in", async () => {
  const a = await newPage();
  const b = await newPage();
  await signIn(a.page);
  await signIn(b.page);
  await authCfg({}, true);
  await Promise.all([a.page.waitForURL(`${BASE}/login`), a.page.getByRole("button", { name: "Sign out" }).click()]);
  assert.ok((await authLog()).includes("logout-local:204"), "local sign-out");
  await b.page.goto(`${BASE}/items`);
  assert.equal(new URL(b.page.url()).pathname, "/items");
  await a.context.close();
  await b.context.close();
});

test("auth: cross-site POSTs to API routes are refused", async () => {
  const { context, page } = await newPage();
  await signIn(page);
  const evil = await page.request.post(`${BASE}/api/assistant`, { headers: { Origin: "https://evil.example" }, data: {} });
  assert.equal(evil.status(), 403);
  const same = await page.request.post(`${BASE}/api/assistant`, { headers: { Origin: BASE }, data: {} });
  assert.notEqual(same.status(), 403, "same-origin passes the check");
  await context.close();
});

/** A page on another site (localhost vs 127.0.0.1) that frames the app, like the Shopify admin. */
function parentServer(port, src, sandbox = "") {
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><title>Admin</title><body style="margin:0;background:#222"><iframe id="app" ${sandbox ? `sandbox="${sandbox}"` : ""} src="${src}" style="border:0;width:1200px;height:860px"></iframe></body>`);
  });
  return new Promise((resolve) => srv.listen(port, "localhost", () => resolve(srv)));
}

test("auth: embedded in another site, sign-in sticks across navigation and reloads", async () => {
  const shopQuery = "embedded=1&shop=htg-e2e.myshopify.com&host=YWRtaW4uc2hvcGlmeS5jb20vc3RvcmUvaHRnLWUyZQ";
  const parent = await parentServer(PARENT_PORT, `${BASE}/?${shopQuery}`);
  try {
    const { context, page } = await newPage({ viewport: { width: 1280, height: 900 } });
    const framedSetCookies = [];
    page.on("response", async (r) => {
      if (r.url().startsWith(BASE)) framedSetCookies.push(...authSetCookies(await r.headersArray()));
    });
    await page.goto(`http://localhost:${PARENT_PORT}/`);
    const frame = page.frameLocator("#app");
    await frame.locator("#email").waitFor();
    assert.equal(await frame.getByTestId("framed-panel").isVisible(), false, "the blocked-cookies panel is not shown");
    await frame.locator("#email").fill(EMAIL);
    await frame.locator("#password").fill(PASSWORD);
    await frame.locator("button:text('Sign in')").click();
    await frame.getByRole("heading", { name: "Home", exact: true }).waitFor();
    const appFrame = () => page.frames().find((f) => f.url().startsWith(BASE));
    // Landed back on the app URL with Shopify's params.
    assert.equal(new URL(appFrame().url()).search, `?${shopQuery}`);
    await page.screenshot({ path: path.join(SHOTS, "embedded-home.png") });

    // Cookies written in the frame are SameSite=None; Secure; Partitioned, with a long life.
    const live = framedSetCookies.filter((c) => c.value !== "");
    assert.ok(live.length > 0, "sign-in in the frame set the auth cookie");
    for (const c of live) {
      assert.equal(String(c.attrs.samesite).toLowerCase(), "none", `${c.name} SameSite=None`);
      assert.equal(c.attrs.secure, true, `${c.name} Secure`);
      assert.equal(c.attrs.partitioned, true, `${c.name} Partitioned`);
      assert.ok(Number(c.attrs["max-age"]) >= 30 * DAY, `${c.name} long Max-Age`);
    }

    // Navigate inside the frame, then reload the whole admin page twice.
    await appFrame().goto(`${BASE}/items`);
    await frame.getByRole("heading", { name: "Items", exact: true }).waitFor();
    await page.reload();
    await frame.getByRole("heading", { name: "Home", exact: true }).waitFor();
    await page.reload();
    await frame.getByRole("heading", { name: "Home", exact: true }).waitFor();
    assert.equal(await frame.locator("#email").count(), 0, "never bounced to the login form");

    // The same browser at top level has its own (unpartitioned) jar: the framed session does not leak into it.
    const top = await context.newPage();
    await top.goto(`${BASE}/`);
    assert.equal(new URL(top.url()).pathname, "/login");
    await context.close();
  } finally {
    parent.close();
  }
});

test("auth: a frame that cannot keep cookies shows the open-in-a-tab panel, not the form", async () => {
  // A sandboxed frame without same-origin access has no cookies at all (like a browser blocking them).
  const parent = await parentServer(PARENT_PORT, `${BASE}/login`, "allow-scripts allow-forms allow-popups");
  try {
    const { context, page } = await newPage();
    await page.goto(`http://localhost:${PARENT_PORT}/`);
    const frame = page.frameLocator("#app");
    await frame.getByTestId("framed-panel").waitFor({ state: "visible" });
    assert.match(await frame.getByTestId("framed-panel").innerText(), /blocking sign-in inside Shopify/);
    assert.equal(await frame.locator("#email").count(), 0, "no sign-in form");
    assert.equal(await frame.getByTestId("framed-open-tab").getAttribute("target"), "_blank");
    await page.screenshot({ path: path.join(SHOTS, "embedded-blocked.png") });
    // Top level: the form, no panel.
    const top = await context.newPage();
    await top.goto(`${BASE}/login`);
    assert.equal(await top.locator("#email").isVisible(), true);
    assert.equal(await top.getByTestId("framed-panel").isVisible(), false);
    await context.close();
  } finally {
    parent.close();
  }
});

test("auth: another site may not frame the hub", async () => {
  const other = await parentServer(0, `${BASE}/login`);
  try {
    const { context, page } = await newPage();
    await page.goto(`http://localhost:${other.address().port}/`);
    await sleep(1500);
    const f = page.frames().find((x) => x !== page.mainFrame());
    const hasForm = f ? await f.locator("#email").count().catch(() => 0) : 0;
    assert.equal(hasForm, 0, "the browser refused to render the hub in a frame from an unlisted origin");
    await context.close();
  } finally {
    other.close();
  }
});
