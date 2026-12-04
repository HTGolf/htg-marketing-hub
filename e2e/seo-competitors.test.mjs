// End-to-end tests for competitor grading in the SEO area: add a competitor's site (e2e/mock-rival-site.mjs),
// grade it with the same audit as the store (e2e/mock-site.mjs), compare, and write AI takeaways with the mock model.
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
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const CLAUDE = process.env.E2E_CLAUDE_URL;
const SUPABASE = process.env.E2E_SUPABASE_URL;
const SITE = process.env.E2E_SITE_URL;
const RIVAL = process.env.E2E_RIVAL_URL;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "seo-competitors");
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, CLAUDE, SUPABASE, SITE, RIVAL })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, context, page;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const takeawayCalls = async () => ((await (await fetch(`${CLAUDE}/__requests`)).json()) ?? []).filter((r) => "htg_advantages" in (r.body.output_config?.format?.schema?.properties ?? {}));
const rivalRequests = async () => (await fetch(`${RIVAL}/__requests`)).json();

async function shots(name, { fullPage = false } = {}) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`), fullPage });
  }
  await page.setViewportSize(DESKTOP);
}

async function login(p, base) {
  await p.goto(`${base}/login`);
  await p.fill("#email", EMAIL);
  await p.fill("#password", PASSWORD);
  await Promise.all([p.waitForURL(`${base}/`), p.click("button:text('Sign in')")]);
}

async function waitForIdle(testId, timeout = 120_000) {
  await page.waitForFunction(
    (id) => {
      const btn = document.querySelector(`[data-testid=${id}]`);
      return btn && !btn.disabled && !document.querySelector("[data-testid=audit-progress]");
    },
    testId,
    { timeout },
  );
}

before(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 2) });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => d.accept());
  await login(page, BASE);
  await fetch(`${SUPABASE}/__clear?tables=seo_audits,seo_competitors,seo_competitor_audits`, { method: "POST" });
  await fetch(`${SITE}/__protect?on=0`, { method: "POST" });
  await fetch(`${SITE}/__version?v=1`);
  // Our own store's audit first, so there is something to compare with.
  await page.goto(`${BASE}/seo`);
  await page.getByTestId("run-audit").click();
  await page.getByTestId("audit-progress").waitFor();
  await waitForIdle("run-audit");
  await page.getByTestId("audit-score").waitFor();
});
after(async () => {
  await browser?.close();
});

test("the Competitors tab starts empty, refuses bad and own addresses, and fetches nothing on load", async () => {
  await page.goto(`${BASE}/seo`);
  await page.getByRole("link", { name: "Competitors" }).click();
  await page.waitForURL(`${BASE}/seo/competitors`);
  await page.getByTestId("competitors-empty").waitFor();
  assert.equal((await rivalRequests()).length, 0);

  await page.fill("#competitor-url", "not a site");
  await page.getByTestId("add-competitor-submit").click();
  await page.getByTestId("add-competitor-error").waitFor();
  assert.match(await page.getByTestId("add-competitor-error").innerText(), /can't be graded|full website address/);

  await page.fill("#competitor-url", SITE);
  await page.getByTestId("add-competitor-submit").click();
  await page.waitForFunction(() => /own store/.test(document.querySelector("[data-testid=add-competitor-error]")?.textContent ?? ""));

  await page.fill("#competitor-url", "https://10.0.0.8");
  await page.getByTestId("add-competitor-submit").click();
  await page.waitForFunction(() => /IP addresses/.test(document.querySelector("[data-testid=add-competitor-error]")?.textContent ?? ""));
  assert.equal((await state()).seo_competitors.length, 0);
});

test("adding a site grades it with the same audit, without the storefront password, and compares it with ours", async () => {
  await page.goto(`${BASE}/seo/competitors`);
  await page.fill("#competitor-url", RIVAL);
  await page.fill("#competitor-name", "Rival Golf");
  await page.getByTestId("add-competitor-submit").click();
  await page.waitForURL(/\/seo\/competitors\/[0-9a-f-]{36}\?grade=1/);
  // Grading starts by itself right after adding.
  await page.getByTestId("audit-progress").waitFor();
  await waitForIdle("grade-competitor");
  await page.getByTestId("head-to-head").waitFor();

  const db = await state();
  assert.equal(db.seo_competitors.length, 1);
  const run = db.seo_competitor_audits[0];
  assert.equal(run.status, "done");
  assert.equal(run.site_url, `${RIVAL}/`);
  assert.equal(run.state, null);
  // Our own audit is untouched: still exactly one run.
  assert.equal(db.seo_audits.length, 1);

  // Never the storefront password: no POST and no cookies sent to the competitor, robots.txt obeyed.
  const reqs = await rivalRequests();
  assert.ok(reqs.some((r) => r.path === "/robots.txt"));
  assert.ok(reqs.some((r) => r.path === "/products/forged-wedge"));
  assert.ok(!reqs.some((r) => r.method === "POST" || r.path === "/password" || r.cookie));
  assert.ok(!reqs.some((r) => r.path === "/checkout"));

  const ours = Number(await page.getByTestId("ours-score").innerText());
  const theirs = Number(await page.getByTestId("theirs-score").innerText());
  assert.equal(theirs, run.score);
  assert.equal(ours, db.seo_audits[0].score);
  assert.ok(theirs > ours, `the tidier rival should score higher (${theirs} vs ${ours})`);

  // Deterministic strengths: llms.txt and FAQ schema only they have; AI crawler blocking only we do.
  assert.match(await page.getByTestId("schema-only-theirs").innerText(), /FAQPage/);
  assert.equal(await page.getByTestId("fact-llms").getAttribute("data-better"), "theirs");
  assert.equal(await page.getByTestId("fact-ai").getAttribute("data-better"), "theirs");
  const theyBetter = await page.getByTestId("they-better").innerText();
  assert.match(theyBetter, /AI crawlers|broken|description/i);
  // Their own problems are listed too (a product with no title).
  assert.equal(await page.locator("[data-testid=their-issues] [data-code=title_missing]").count(), 1);
  // No AI yet.
  assert.equal((await takeawayCalls()).length, 0);
  await page.getByTestId("takeaways-empty").waitFor();
  await page.screenshot({ path: path.join(SHOTS, "compare-1440.png"), fullPage: true });
});

test("takeaways: one AI call on the button, saved and reused, example pages limited to the competitor's own", async () => {
  const before = (await takeawayCalls()).length;
  await page.getByTestId("takeaways-get").click();
  await page.getByTestId("takeaways-list").waitFor();
  assert.equal((await takeawayCalls()).length, before + 1);
  const call = (await takeawayCalls()).at(-1);
  assert.equal(call.body.model, "claude-sonnet-5-5");
  const user = JSON.stringify(call.body.messages);
  assert.match(user, /audit_data/);
  assert.match(user, /FAQPage/);
  assert.equal(await page.getByTestId("takeaway").count(), 3);
  const first = page.getByTestId("takeaway").first();
  assert.match(await first.innerText(), /FAQ structured data/);
  // The made-up outside address is dropped; the real competitor page stays.
  assert.equal(await first.locator("a[href*='evil.example.net']").count(), 0);
  assert.equal(await first.locator(`a[href^='${RIVAL}']`).count(), 1);
  await page.getByTestId("takeaways-advantages").waitFor();

  const db = await state();
  assert.ok(db.seo_competitor_audits[0].takeaways);
  assert.ok(db.ai_usage.some((u) => u.agent === "seo_competitor_takeaways"));

  // Reload: read from the database, no new call.
  await page.reload();
  await page.getByTestId("takeaways-list").waitFor();
  assert.equal(await page.getByTestId("takeaways").getAttribute("data-state"), "saved");
  assert.equal((await takeawayCalls()).length, before + 1);
  await page.getByTestId("takeaways").scrollIntoViewIfNeeded();
  await shots("takeaways");
  await page.evaluate(() => window.scrollTo(0, 0));
  await shots("detail");
});

test("the scoreboard lists our store and the competitor with the score difference", async () => {
  await page.goto(`${BASE}/seo/competitors`);
  await page.getByTestId("scoreboard").waitFor();
  assert.equal(await page.getByTestId("scoreboard-row").count(), 1);
  assert.match(await page.getByTestId("scoreboard-ours").innerText(), /Us/);
  assert.match(await page.getByTestId("score-delta").innerText(), /^\+\d+ vs us$/);
  await shots("scoreboard");
});

test("removing a competitor deletes it and its runs", async () => {
  await page.getByTestId("scoreboard-row").getByRole("link", { name: "Rival Golf", exact: true }).click();
  await page.getByTestId("remove-competitor").waitFor();
  await Promise.all([page.waitForURL(`${BASE}/seo/competitors`), page.getByTestId("remove-competitor").click()]);
  await page.getByTestId("competitors-empty").waitFor();
  const db = await state();
  assert.equal(db.seo_competitors.length, 0);
  assert.equal(db.seo_competitor_audits.length, 0);
});

test("without migration 0013 the tab says to run it", async () => {
  await fetch(`${SUPABASE}/__table?name=seo_competitors&missing=1`, { method: "POST" });
  try {
    await page.goto(`${BASE}/seo/competitors`);
    await page.getByTestId("competitors-missing").waitFor();
    assert.match(await page.getByTestId("competitors-missing").innerText(), /migration 0013/);
  } finally {
    await fetch(`${SUPABASE}/__table?name=seo_competitors&missing=0`, { method: "POST" });
  }
});
