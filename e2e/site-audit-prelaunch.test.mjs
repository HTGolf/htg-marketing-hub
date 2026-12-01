// End-to-end tests for auditing a store that isn't launched yet (Shopify's storefront password), against
// e2e/mock-site.mjs in password mode. The main app server has SEO_STOREFRONT_PASSWORD; the "scope" server audits the
// same mock site without one. Runs after e2e/seo.test.mjs (node sorts the files by name; it shares the mock database and site).
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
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
const NO_PW = process.env.E2E_SCOPE_URL;
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const CLAUDE = process.env.E2E_CLAUDE_URL;
const SUPABASE = process.env.E2E_SUPABASE_URL;
const SITE = process.env.E2E_SITE_URL;
const STOREFRONT_PW = process.env.E2E_STOREFRONT_PASSWORD;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "seo-pw");
for (const [k, v] of Object.entries({ BASE, NO_PW, EMAIL, PASSWORD, CLAUDE, SUPABASE, SITE, STOREFRONT_PW })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const SITE_HOST = new URL(SITE).host;
// The same mock server under another host name: a different origin, which must never get the password or cookies.
const OTHER_HOST = SITE_HOST.replace("127.0.0.1", "localhost");

let browser;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const newestRun = async () => (await state()).seo_audits.slice().sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)))[0];
const siteRequests = async (clear = false) => (await fetch(`${SITE}/__requests${clear ? "?clear=1" : ""}`)).json();
const protect = async (params) => (await fetch(`${SITE}/__protect?${new URLSearchParams(params)}`, { method: "POST" })).json();
const suggestionCalls = async () =>
  (await (await fetch(`${CLAUDE}/__requests`)).json()).filter((r) => "enough_data" in (r.body.output_config?.format?.schema?.properties ?? {}));

async function signedInPage(base) {
  // Cookies are per host, not per port, so each app server gets its own browser context.
  const context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${base}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL(`${base}/`), page.click("button:text('Sign in')")]);
  return { context, page };
}

async function runToCompletion(page) {
  await page.getByTestId("run-audit").click();
  await page.getByTestId("audit-progress").waitFor();
  await page.waitForFunction(
    () => {
      const btn = document.querySelector("[data-testid=run-audit]");
      return btn && !btn.disabled && !document.querySelector("[data-testid=audit-progress]");
    },
    null,
    { timeout: 120_000 },
  );
}

/** Nothing the app saved or showed contains the password or the store's session cookie. */
async function assertNoSecrets(page, digest) {
  const db = JSON.stringify(await state());
  assert.ok(!db.includes(STOREFRONT_PW), "the password is not in the database");
  assert.ok(!db.includes(digest), "the session cookie is not in the database");
  const html = await page.content();
  assert.ok(!html.includes(STOREFRONT_PW), "the password is not on the page");
  assert.ok(!html.includes(digest), "the session cookie is not on the page");
}

/** Every request that carried a cookie or the password went to the configured site, and nothing went elsewhere. */
function assertStayedOnSite(reqs) {
  assert.ok(!reqs.some((r) => r.host === OTHER_HOST), `nothing was sent to ${OTHER_HOST}`);
  for (const r of reqs) {
    if (r.cookie || r.body?.includes(encodeURIComponent(STOREFRONT_PW)) || r.body?.includes(STOREFRONT_PW)) {
      assert.equal(r.host, SITE_HOST, `${r.method} ${r.path} went to the audited site`);
    }
  }
  const withPassword = reqs.filter((r) => r.body?.includes(`password=${encodeURIComponent(STOREFRONT_PW)}`));
  assert.ok(withPassword.every((r) => r.method === "POST" && r.path === "/password"), "the password is only ever posted to /password");
}

before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await protect({ on: "0" }).catch(() => {});
  await browser?.close();
});

test("seo pre-launch: password page and no password set: the audit stops and says to add SEO_STOREFRONT_PASSWORD", async () => {
  await protect({ on: "1", password: STOREFRONT_PW });
  const { context, page } = await signedInPage(NO_PW);
  try {
    await page.goto(`${NO_PW}/seo`);
    await siteRequests(true);
    await page.getByTestId("run-audit").click();
    const panel = page.getByTestId("seo-password-needed");
    await panel.waitFor({ timeout: 60_000 });
    const text = await panel.innerText();
    assert.match(text, /The store is password protected/);
    assert.match(text, /Add SEO_STOREFRONT_PASSWORD in Vercel/);
    assert.match(text, /instead of checking the password page/);
    assert.equal(await page.locator("[role=alert]").filter({ hasText: "password protected" }).count(), 0, "said once, in the panel");

    const run = await newestRun();
    assert.equal(run.status, "failed");
    assert.match(run.error, /SEO_STOREFRONT_PASSWORD/);
    assert.equal(run.state, null);
    assert.equal(run.issues ?? null, null, "the password page was not audited");
    const reqs = await siteRequests();
    assert.deepEqual(
      reqs.map((r) => `${r.method} ${r.path}`),
      ["GET /", "GET /password"],
      "only the home page (and its redirect to the password page) was fetched",
    );
    await page.reload();
    await panel.waitFor();
    await page.screenshot({ path: path.join(SHOTS, "password-needed-1440.png"), fullPage: true });
  } finally {
    await context.close();
  }
});

test("seo pre-launch: a password the store refuses stops with 'not accepted'", async () => {
  await protect({ on: "1", password: "a-different-password" });
  const { context, page } = await signedInPage(BASE);
  try {
    await page.goto(`${BASE}/seo`);
    await siteRequests(true);
    await page.getByTestId("run-audit").click();
    const panel = page.getByTestId("seo-password-rejected");
    await panel.waitFor({ timeout: 60_000 });
    assert.match(await panel.innerText(), /The storefront password was not accepted/);
    const run = await newestRun();
    assert.equal(run.status, "failed");
    assert.match(run.error, /was not accepted/);
    const reqs = await siteRequests();
    assert.equal(reqs.filter((r) => r.method === "POST").length, 1, "one sign-in attempt");
    assert.ok(!reqs.some((r) => ["/robots.txt", "/sitemap.xml", "/products/tour-wedge"].includes(r.path)), "nothing was audited");
    assertStayedOnSite(reqs);
    const { digest } = await protect({ on: "1", password: "a-different-password" });
    await assertNoSecrets(page, digest);
    await page.screenshot({ path: path.join(SHOTS, "password-rejected-1440.png"), fullPage: false });
  } finally {
    await context.close();
  }
});

test("seo pre-launch: signed in, the real pages are audited, marked pre-launch, password findings expected until launch", async () => {
  const { digest } = await protect({ on: "1", password: STOREFRONT_PW });
  const { context, page } = await signedInPage(BASE);
  try {
    await page.goto(`${BASE}/seo`);
    await siteRequests(true);
    await runToCompletion(page);
    await page.getByTestId("prelaunch-label").waitFor();

    const run = await newestRun();
    assert.equal(run.status, "done");
    assert.equal(run.summary.prelaunch, true, "the run is flagged pre-launch");
    assert.equal(run.site.storefront, "prelaunch");
    assert.ok(run.pages.some((p) => p.title === "Harry Taylor Golf | Premium wedges and junior golf sets"), "the real home page was audited");
    assert.ok(!run.pages.some((p) => /Opening soon/.test(p.title ?? "")), "not the password page");

    const expected = run.issues.filter((i) => i.expected).map((i) => i.code).sort();
    for (const c of ["robots_blocks_all", "sitemap_missing", "ai_crawlers_blocked", "home_noindex", "noindex"]) assert.ok(expected.includes(c), `${c} expected until launch (got ${expected})`);
    assert.ok(run.issues.filter((i) => i.expected).every((i) => i.points === 0), "expected findings take no points");
    assert.equal(run.summary.expected, expected.length);
    for (const c of ["description_duplicate", "images_missing_alt", "broken_links", "heading_order"]) {
      const issue = run.issues.find((i) => i.code === c);
      assert.ok(issue && !issue.expected && issue.points > 0, `${c} is scored as usual`);
    }

    // Every request after signing in carried the session; nothing left the site.
    const reqs = await siteRequests();
    assert.ok(reqs.filter((r) => r.method === "POST" && r.path === "/password").length >= 2, "signed in again on later steps");
    const crawl = reqs.filter((r) => r.method === "GET" && /^\/(products|collections|pages)\//.test(r.path));
    assert.ok(crawl.length >= 4);
    assert.ok(crawl.every((r) => r.cookie?.includes(`storefront_digest=${digest}`)), "crawl requests carry the session cookie");
    assertStayedOnSite(reqs);

    // On the page: label, expected-until-launch section, history chip, site checks.
    assert.match(await page.getByTestId("prelaunch-label").innerText(), /Pre-launch\s*Audited behind the storefront password/);
    const section = page.getByTestId("expected-issues");
    assert.match(await section.innerText(), /Expected until launch[\s\S]*robots\.txt/);
    assert.ok((await section.getByTestId("expected-chip").count()) >= 4);
    assert.equal(await page.getByTestId("issue-list").getByTestId("expected-chip").count(), 0, "scored list has no expected issues");
    assert.ok((await page.getByTestId("history-prelaunch").count()) >= 1);
    assert.match(await page.getByTestId("site-checks").innerText(), /expected until launch/);
    await assertNoSecrets(page, digest);
    await page.screenshot({ path: path.join(SHOTS, "prelaunch-results-1440.png"), fullPage: true });

    // Suggestions are told the run is pre-launch, and only when the button is pressed.
    const before = (await suggestionCalls()).length;
    await page.reload();
    const panel = page.getByTestId("suggestions-seo");
    await panel.waitFor();
    assert.equal((await suggestionCalls()).length, before, "opening the page calls no model");
    const button = (await panel.getByTestId("suggestions-refresh").count()) ? panel.getByTestId("suggestions-refresh") : panel.getByTestId("suggestions-get");
    await button.click();
    await page.waitForFunction(() => document.querySelector("[data-testid=suggestions-seo]")?.dataset.state === "saved", null, { timeout: 30_000 });
    const prompt = (await suggestionCalls()).at(-1).body.messages[0].content;
    assert.match(prompt, /"pre_launch":"The store is not launched yet/);
    assert.match(prompt, /"expected_until_launch":\[/);
    assert.ok(!prompt.includes(STOREFRONT_PW));

    // Search and AI explains the blocked crawlers.
    await page.goto(`${BASE}/seo/search`);
    assert.match(await page.getByTestId("ai-readiness").innerText(), /GPTBot \(OpenAI\)\s+Blocked while the store is password protected \(expected until launch\)/);
  } finally {
    await context.close();
  }
});

test("seo pre-launch: the password and cookies never go to another host, even when the store redirects there", async () => {
  // The sign-in reply redirects to another host, and the home page links to a page that redirects there too.
  const { digest } = await protect({ on: "1", password: STOREFRONT_PW, postRedirect: `http://${OTHER_HOST}/after-sign-in` });
  const { context, page } = await signedInPage(BASE);
  try {
    await page.goto(`${BASE}/seo`);
    await siteRequests(true);
    await runToCompletion(page);
    await page.getByTestId("prelaunch-label").waitFor();
    const run = await newestRun();
    assert.equal(run.status, "done");
    const reqs = await siteRequests();
    assert.ok(reqs.some((r) => r.path === "/away-local"), "the redirecting page was requested");
    assertStayedOnSite(reqs);
    const offsite = run.issues.find((i) => i.code === "offsite_redirect");
    assert.ok(offsite.items.some((i) => i.url.endsWith("/away-local")), "the off-site redirect is reported, not followed");
    await assertNoSecrets(page, digest);
  } finally {
    await context.close();
    await protect({ on: "0" });
  }
});
