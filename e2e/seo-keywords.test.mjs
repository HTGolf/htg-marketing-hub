// End-to-end tests for keyword opportunities on SEO, Search and AI: the rules over Search Console numbers (from
// e2e/mock-google.mjs, reached through the test-only GSC_API_BASE_URL) and the latest audit, the Fix panel opened
// from an opportunity with its target keyword (passed to the AI only on Draft), the downloads, and the
// pre-launch empty state. Nothing here reaches a real service.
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
const SHOPIFY = process.env.E2E_SHOPIFY_URL;
const SITE = process.env.E2E_SITE_URL;
const GOOGLE = process.env.E2E_GOOGLE_URL;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "seo-fix");
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, CLAUDE, SUPABASE, SHOPIFY, SITE, GOOGLE })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, context, page;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const draftCalls = async () => ((await (await fetch(`${CLAUDE}/__requests`)).json()) ?? []).filter((r) => "proposed" in (r.body.output_config?.format?.schema?.properties ?? {}));
const shopifyOps = async () => (await (await fetch(`${SHOPIFY}/__requests`)).json()).map((r) => r.op).filter(Boolean);
const writes = async () => (await shopifyOps()).filter((op) => /^SeoFix\w+(Update|Delete)$/.test(op));
const shop = async () => (await fetch(`${SHOPIFY}/__seo/state`)).json();
const googleCalls = async () => (await fetch(`${GOOGLE}/__requests`)).json();
const opp = (kind, attr, value) => page.locator(`[data-testid=opp-row][data-kind=${kind}][data-${attr}="${value}"]`);

async function shots(name, { fullPage = false, prepare } = {}) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    if (prepare) await prepare();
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

/** Search and AI with fresh Search Console numbers (Refresh drops the hour-long cache). */
async function searchPage(expected) {
  await page.goto(`${BASE}/seo/search`);
  const card = page.getByTestId("google-card");
  await card.waitFor();
  // Wait for the Refresh server action itself (the state may already match from the cache).
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/seo/search", { timeout: 30_000 }),
    card.getByRole("button", { name: "Refresh" }).click(),
  ]);
  await page.waitForFunction((s) => document.querySelector("[data-testid=google-card]")?.dataset.state === s, expected, { timeout: 30_000 });
  await page.getByTestId("opportunities").waitFor();
}

before(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 2, acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  await login(page, BASE);
  await fetch(`${SHOPIFY}/__seo/reset`);
  await fetch(`${GOOGLE}/__mode?data=1`, { method: "POST" });
  // A fresh audit of version 1 of the mock store (titles and descriptions with problems on known pages).
  await fetch(`${SITE}/__protect?on=0`, { method: "POST" });
  await fetch(`${SITE}/__version?v=1`);
  await page.goto(`${BASE}/seo`);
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
  await page.getByTestId("fix-list-section").waitFor();
});
after(async () => {
  await fetch(`${GOOGLE}/__mode?data=1`, { method: "POST" }).catch(() => {});
  await browser?.close();
});

test("opportunities: plain-rule rows with why and what would help; top tables unchanged; loading writes nothing and calls no AI", async () => {
  await fetch(`${SHOPIFY}/__requests?clear=1`);
  await fetch(`${GOOGLE}/__requests?clear=1`);
  const draftsBefore = (await draftCalls()).length;
  await searchPage("connected");

  // The query+page pairs are read with the deeper lists; the top tables still show their rows.
  const calls = (await googleCalls()).filter((r) => r.path.endsWith("/searchAnalytics/query"));
  assert.deepEqual([...new Set(calls.map((c) => c.body.dimensions.join("+")))].sort(), ["date", "page", "query", "query+page"]);
  assert.equal(calls.find((c) => c.body.dimensions.join() === "query").body.rowLimit, 250);
  assert.equal(await page.getByTestId("gsc-queries-row").count(), 7);
  assert.equal(await page.getByTestId("gsc-pages-row").count(), 5);

  const section = page.getByTestId("opportunities");
  assert.equal(await section.getAttribute("data-state"), "ok");

  // (a) Close to the top, mapped from the live domain onto the audited site, with Fix.
  const wedges = opp("close_to_top", "query", "golf wedges");
  assert.equal(await wedges.getAttribute("data-path"), "/collections/wedges");
  assert.match(await wedges.getByTestId("opp-why").innerText(), /"golf wedges" shows on \/collections\/wedges at position 8\.2 on average \(900 impressions\)/);
  assert.match(await wedges.getByTestId("opp-help").innerText(), /Use "golf wedges" naturally in the SEO title and meta description/);
  assert.deepEqual(await wedges.getByTestId("opp-fix").evaluateAll((els) => els.map((e) => e.dataset.field)), ["seo_title", "seo_description"]);
  // Page two.
  assert.match(await opp("close_to_top", "query", "junior golf clubs by height").getByTestId("opp-why").innerText(), /page two of Google/);

  // (b) Few clicks for the position, with the rule-of-thumb benchmark in the reason.
  const low = opp("low_ctr", "query", "56 degree wedge");
  assert.match(await low.getByTestId("opp-why").innerText(), /seen 600 times on \/products\/tour-wedge at position 3\.1 but clicked 1\.0% of the time; about 10% is typical there \(a rough guide\)/);
  assert.match(await low.getByTestId("opp-numbers").innerText(), /typical about 10%/);
  assert.equal(await low.getByTestId("opp-fix").count(), 2);

  // A query whose page is the home page: instructions, no Fix.
  const home = opp("close_to_top", "query", "harry taylor wedges");
  assert.equal(await home.getAttribute("data-path"), "/");
  assert.equal(await home.getByTestId("opp-fix").count(), 0);
  assert.match(await home.getByTestId("opp-no-fix").innerText(), /isn't a product, collection, page or blog post[\s\S]*downloadable fix list/);

  // (c) Title or description problems from the latest audit on pages Google shows.
  const junior = page.locator("[data-testid=opp-row][data-kind=meta_issue][data-path='/products/junior-set'][data-issue=title_missing]");
  assert.equal(await junior.count(), 1);
  assert.match(await junior.getByTestId("opp-why").innerText(), /Google showed \/products\/junior-set 400 times, and the latest audit found:/);
  assert.deepEqual(await junior.getByTestId("opp-fix").evaluateAll((els) => els.map((e) => e.dataset.field)), ["seo_title"]);
  assert.ok((await page.locator("[data-testid=opp-row][data-kind=meta_issue][data-path='/pages/about']").count()) >= 1, "a page with few impressions still counts");
  // Below the position limit nothing is listed.
  assert.equal(await page.locator("[data-testid=opp-row][data-query='golf gloves']").count(), 0);
  assert.equal(await page.locator("[data-testid=opp-row][data-query='harry taylor golf']").count(), 0);

  assert.deepEqual(await writes(), [], "loading the page changes nothing in Shopify");
  assert.equal((await draftCalls()).length, draftsBefore, "and calls no AI");
  await shots("opportunities", { prepare: () => page.locator("#opps-title").evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 110)) });
});

test("Fix from an opportunity: the same panel, pre-loaded for the page, with the keyword shown and passed to Draft only on click", async () => {
  await fetch(`${SHOPIFY}/__requests?clear=1`);
  await page.goto(`${BASE}/seo/search`);
  const before = (await draftCalls()).length;
  await opp("close_to_top", "query", "golf wedges").locator("[data-testid=opp-fix][data-field=seo_title]").click();
  const panel = page.getByTestId("fix-panel");
  await panel.getByTestId("fix-ready").waitFor();
  assert.equal(await panel.getByTestId("fix-ready").getAttribute("data-resource"), "collection");
  assert.match(await panel.getByTestId("fix-keyword").innerText(), /Target keyword: golf wedges/);
  assert.equal(await panel.getByTestId("fix-current").innerText(), "Wedges | Harry Taylor Golf", "read live from Shopify");
  assert.equal((await draftCalls()).length, before, "opening Fix calls no AI");

  await panel.getByTestId("fix-draft").click();
  // (A draft saved earlier for this collection may already be in the box; this one is new because of the keyword.)
  await page.waitForFunction(() => /Drafted by AI just now/.test(document.querySelector("[data-testid=fix-draft-note]")?.textContent ?? ""));
  const calls = await draftCalls();
  assert.equal(calls.length, before + 1, "one AI call, on the click");
  const call = calls.at(-1).body;
  assert.equal(call.output_config.effort, "low", "the lightest tier");
  const user = call.messages[0].content;
  const block = /<store_data>\n([\s\S]*)\n<\/store_data>/.exec(user)?.[1] ?? "";
  assert.match(block, /"target_keyword":"golf wedges"/, "the keyword travels as data");
  assert.ok(!user.replace(block, "").includes("golf wedges"), "and nowhere else");
  const proposal = await panel.getByTestId("fix-proposed").inputValue();
  assert.equal(proposal, "Golf Wedges: Wedges Fitted for Your Game | Harry Taylor Golf", "the draft uses the keyword");
  assert.deepEqual(await writes(), [], "a draft changes nothing");
  await shots("opportunity-fix-panel", { prepare: () => panel.getByTestId("fix-proposed").scrollIntoViewIfNeeded() });

  await panel.getByTestId("fix-approve").click();
  await panel.getByTestId("fix-applied").waitFor();
  assert.deepEqual(await writes(), ["SeoFixCollectionUpdate"]);
  assert.equal((await shop()).collections.wedges.seo.title, proposal);
  const change = (await state()).seo_fix_changes.find((c) => c.new_value === proposal);
  assert.deepEqual([change.status, change.page_url, change.field], ["applied", `${SITE}/collections/wedges`, "seo_title"]);

  // Undo, confirmed, so the store is as it was.
  await panel.getByTestId("fix-undo").click();
  await panel.getByTestId("fix-undo-yes").click();
  await panel.getByTestId("fix-undone").waitFor();
  assert.equal((await shop()).collections.wedges.seo.title, "Wedges | Harry Taylor Golf");
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
});

test("download: opportunities are on the spreadsheet and the printable fix list", async () => {
  await page.goto(`${BASE}/seo/search`);
  const csv = await page.evaluate(async () => (await fetch("/api/seo/fix-list")).text());
  const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
  const kw = lines.filter((l) => l.startsWith("Keyword,"));
  assert.ok(kw.length >= 5, `keyword rows (${kw.length})`);
  assert.ok(kw.some((l) => /^Keyword,,opportunity,Search \(Google\),"Close to the top: ""golf wedges""",\/collections\/wedges,/.test(l)));
  assert.ok(kw.some((l) => l.includes('""harry taylor wedges""') && /,No,"Google Search Console, last 28 days/.test(l)), "rows without Fix keep their instructions");
  await page.goto(`${BASE}/seo/fix-list/print`);
  const printed = page.getByTestId("print-opportunities");
  await printed.waitFor();
  assert.match(await printed.innerText(), /Keyword opportunities[\s\S]*What would help[\s\S]*Close to the top: "golf wedges"/i);
  await shots("printable-opportunities", { prepare: () => printed.scrollIntoViewIfNeeded() });
});

test("empty state: before Google has data, the list says so and points to the fix list", async () => {
  await fetch(`${GOOGLE}/__mode?data=0`, { method: "POST" });
  try {
    await searchPage("empty");
    const empty = page.getByTestId("opps-empty");
    assert.match(await empty.innerText(), /Keyword opportunities appear once Google has search data[\s\S]*The fix list from the site audit works today/);
    assert.equal(await page.getByTestId("opp-row").count(), 0);
    await shots("opportunities-empty", { prepare: () => empty.evaluate((e) => e.scrollIntoView({ block: "center" })) });
    await page.getByTestId("opps-to-fix-list").click();
    await page.waitForURL(`${BASE}/seo#fix-title`);
    await page.getByTestId("fix-list-section").waitFor();
    // The downloads still work, without keyword rows.
    const csv = await page.evaluate(async () => (await fetch("/api/seo/fix-list")).text());
    assert.ok(!csv.includes("\r\nKeyword,"));
  } finally {
    await fetch(`${GOOGLE}/__mode?data=1`, { method: "POST" });
  }
});
