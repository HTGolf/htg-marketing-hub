// End-to-end tests for analytics over any dates (custom ranges, presets, comparison, weekly chart) and the saved
// "How to improve" suggestions (generated only on request, saved, never regenerated on a page load).
// Shopify, Meta, Claude and Supabase are the e2e/mock-*.mjs servers.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import * as fx from "./metrics-fixture.mjs";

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
const BARE = process.env.E2E_BARE_URL;
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const CLAUDE = process.env.E2E_CLAUDE_URL;
const SUPABASE = process.env.E2E_SUPABASE_URL;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "phase4");
for (const [k, v] of Object.entries({ BASE, BARE, EMAIL, PASSWORD, CLAUDE, SUPABASE })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, context, page;
const claudeRequests = async () => (await fetch(`${CLAUDE}/__requests`)).json();
const suggestionCalls = async () => (await claudeRequests()).filter((r) => "enough_data" in (r.body.output_config?.format?.schema?.properties ?? {}));
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const kpi = (id) => page.getByTestId(`kpi-${id}`);
const kpiDelta = async (id) => (await kpi(id).locator("[data-part=delta]").innerText()).replace(/\s+/g, " ").trim();
const usd = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(n);
const TODAY = fx.laToday();
const day = (k) => fx.addDays(TODAY, -k);

/** Shopify sales and Meta spend summed over "days ago" from..to (inclusive), from the fixture. */
function totals(fromK, toK) {
  let sales = 0;
  let spend = 0;
  for (let k = fromK; k <= toK; k++) {
    sales += fx.shopDay(k).sales;
    spend += fx.metaDay(k)?.spend ?? 0;
  }
  return { sales, spend };
}

/** Screenshots at 1440 and 390 px: <name>-1440.png and <name>-390.png. */
async function shots(name, { fullPage = false, prepare } = {}) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    if (prepare) await prepare();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`), fullPage });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, `no sideways scroll at ${size.width}px on ${name} (${over}px over)`);
  }
  await page.setViewportSize(DESKTOP);
}
const show = (testId) => async () => page.getByTestId(testId).evaluate((el) => el.scrollIntoView({ block: "start" }));

before(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1) });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => assert.fail(`unexpected browser dialog: ${d.message()}`));
  await page.goto(`${BASE}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL(`${BASE}/`), page.click("button:text('Sign in')")]);
  await fetch(`${CLAUDE}/__reset`);
  await fetch(`${SUPABASE}/__table?name=ai_suggestions&missing=0`, { method: "POST" });
});
after(async () => {
  await browser?.close();
});

// ---------------------------------------------------------------- custom ranges

test("range: custom dates picked in the UI land in the URL and show the exact totals", async () => {
  await page.goto(`${BASE}/`);
  await page.getByTestId("performance").waitFor();
  await page.getByTestId("range-dates").click();
  const panel = page.getByTestId("range-dates-panel");
  await panel.waitFor();
  await page.getByTestId("range-from").fill(day(20));
  await page.getByTestId("range-to").fill(day(6));
  await shots("range-picker-open", { prepare: async () => {
    if (!(await panel.isVisible())) await page.getByTestId("range-dates").click();
  } });
  if (!(await panel.isVisible())) await page.getByTestId("range-dates").click();
  // Keyboard: the apply button is reachable and submits.
  await page.getByTestId("range-apply").focus();
  await Promise.all([page.waitForURL(new RegExp(`\\?from=${day(20)}&to=${day(6)}$`)), page.keyboard.press("Enter")]);
  await page.getByTestId("performance").waitFor();
  const t = totals(6, 20);
  assert.equal(await kpi("total-sales").locator("[data-part=value]").getAttribute("title"), usd(t.sales));
  assert.equal(await kpi("ad-spend").locator("[data-part=value]").getAttribute("title"), usd(t.spend));
  assert.equal(await page.getByTestId("trend").locator("table tbody tr").count(), 15);
  assert.match(await kpiDelta("total-sales"), /vs prior 15d$/);
  assert.equal(await page.getByTestId("range-control").locator("[aria-current=true]").count(), 0, "no quick pick is active");
  assert.match(await page.getByTestId("range-dates").innerText(), /to/);
});

test("range: a client-side check stops start-after-end before it is sent", async () => {
  await page.goto(`${BASE}/?range=7d`);
  await page.getByTestId("range-dates").click();
  await page.getByTestId("range-from").fill(day(3));
  await page.getByTestId("range-to").fill(day(9));
  await page.getByTestId("range-apply").click();
  assert.match(await page.getByTestId("range-error").innerText(), /start date is after the end date/);
  assert.match(page.url(), /\?range=7d$/);
});

test("range: a one-year URL range is charted by week with exact totals", async () => {
  await page.goto(`${BASE}/?from=${day(365)}&to=${day(1)}`);
  await page.getByTestId("performance").waitFor();
  const t = totals(1, 365);
  assert.equal(await kpi("total-sales").locator("[data-part=value]").getAttribute("title"), usd(t.sales));
  assert.equal(await kpi("ad-spend").locator("[data-part=value]").getAttribute("title"), usd(t.spend));
  assert.match(await page.getByTestId("trend-granularity").innerText(), /^Weekly/);
  // 365 days: 52 full weeks back from the last day; the single day before them counts in the totals only.
  const rows = page.getByTestId("trend").locator("table tbody tr");
  assert.equal(await rows.count(), 52);
  assert.match(await rows.last().locator("th").innerText(), / to /);
  assert.match(await page.getByTestId("trend-granularity").innerText(), /the first day is in the totals, not the chart/);
  await shots("range-one-year-weekly", { fullPage: false, prepare: show("trend") });
});

test("range: calendar presets and invalid ranges", async () => {
  await page.goto(`${BASE}/?range=last-month`);
  await page.getByTestId("performance").waitFor();
  assert.match(await page.getByTestId("range-dates").innerText(), /Last month/);

  // Start after end: a friendly note and the default range.
  await page.goto(`${BASE}/?from=${day(3)}&to=${day(10)}`);
  await page.getByTestId("performance").waitFor();
  const notice = page.getByTestId("range-notice");
  assert.equal(await notice.getAttribute("data-tone"), "error");
  assert.match(await notice.innerText(), /start date is after the end date\. Showing 30 days instead/);
  assert.equal(await page.getByTestId("range-control").locator("[aria-current=true]").innerText(), "30 days");

  // Not a date at all.
  await page.goto(`${BASE}/?from=2026-02-30&to=nonsense`);
  assert.match(await page.getByTestId("range-notice").innerText(), /isn't valid/);

  // Ending in the future is clamped to today, with a quiet note.
  await page.goto(`${BASE}/?from=${day(10)}&to=${fx.addDays(TODAY, 30)}`);
  await page.getByTestId("performance").waitFor();
  assert.equal(await page.getByTestId("range-notice").getAttribute("data-tone"), "info");
  assert.match(await page.getByTestId("range-notice").innerText(), /range ends today/);
  assert.equal(await page.getByTestId("trend").locator("table tbody tr").count(), 11);

  // Over a year is cut to the last 366 days.
  await page.goto(`${BASE}/?from=${day(800)}&to=${day(1)}`);
  assert.match(await page.getByTestId("range-notice").innerText(), /up to 366 days/);
  const t = totals(1, 366);
  assert.equal(await kpi("total-sales").locator("[data-part=value]").getAttribute("title"), usd(t.sales));
});

test("comparison: last year and none change deltas, chart and legend", async () => {
  await page.goto(`${BASE}/?range=7d`);
  await page.getByTestId("performance").waitFor();
  await page.getByTestId("compare-control").click();
  await Promise.all([page.waitForURL(/\?range=7d&compare=year$/), page.getByTestId("compare-option-year").click()]);
  await page.getByTestId("performance").waitFor();
  assert.match(await kpiDelta("total-sales"), /vs last year$/);
  assert.match(await page.getByTestId("trend").innerText(), /Sales, last year/);
  assert.match(await page.getByTestId("compare-control").innerText(), /Last year/);
  // The range control keeps the comparison.
  assert.equal(await page.getByRole("link", { name: "30 days", exact: true }).getAttribute("href"), "/?compare=year");

  await page.getByTestId("compare-control").click();
  await Promise.all([page.waitForURL(/compare=none$/), page.getByTestId("compare-option-none").click()]);
  await page.getByTestId("performance").waitFor();
  assert.equal(await kpiDelta("total-sales"), "");
  assert.doesNotMatch(await page.getByTestId("trend").innerText(), /Sales, /);
  assert.equal(await page.getByTestId("trend").locator("table thead th").count(), 3, "date, ad spend, sales: no prior series");

  await page.getByTestId("compare-control").click();
  await Promise.all([page.waitForURL(/\?range=7d$/), page.getByTestId("compare-option-previous").click()]);
  assert.match(await kpiDelta("total-sales"), /vs prior 7d$/);
});

// ---------------------------------------------------------------- suggestions

test("suggestions: Home empty, generate, saved and shown after reload with no model call", async () => {
  await fetch(`${CLAUDE}/__reset`);
  await page.goto(`${BASE}/?range=7d`);
  const panel = page.getByTestId("suggestions-home");
  await panel.waitFor();
  assert.equal(await panel.getAttribute("data-state"), "empty");
  assert.equal((await suggestionCalls()).length, 0, "loading Home never calls the model");
  await shots("suggestions-home-empty", { prepare: show("suggestions-home") });

  await panel.getByTestId("suggestions-get").click();
  await panel.getByTestId("suggestions-list").waitFor();
  const calls = await suggestionCalls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, "claude-haiku-5-5", "cheapest model");
  // The model got the exact numbers on screen and was told to use only them.
  const user = calls[0].body.messages[0].content;
  assert.match(user, new RegExp(`"from":"${day(7)}","to":"${day(1)}"`));
  assert.match(user, new RegExp(usd(totals(1, 7).sales).replace(/[$.]/g, "\\$&")));
  assert.match(JSON.stringify(calls[0].body.system), /Never invent/);
  assert.equal(await panel.getByTestId("suggestion").count(), 4);
  assert.match(await panel.getByTestId("suggestion").first().innerText(), /High impact[\s\S]*Lift return toward the \$6 goal[\s\S]*Next step/);
  await panel.getByTestId("suggestions-meta").getByText("just now").waitFor();
  assert.match(await panel.getByTestId("suggestions-meta").innerText(), /Updated just now by you/);

  const db = await state();
  const row = db.ai_suggestions.find((r) => r.scope === "home");
  assert.equal(row.scope_key, "7d|previous");
  assert.match(row.input_hash, /^[0-9a-f]{64}$/);
  const usage = db.ai_usage.find((u) => u.id === row.usage_id);
  assert.equal(usage?.agent, "suggestions", "logged in ai_usage as suggestions");

  // Reload: the saved set shows, and the model is not called again.
  await page.reload();
  await panel.getByTestId("suggestions-list").waitFor();
  assert.equal(await panel.getAttribute("data-state"), "saved");
  assert.equal((await suggestionCalls()).length, 1, "zero model calls on reload");
  await page.goto(`${BASE}/?range=7d`);
  await panel.getByTestId("suggestions-list").waitFor();
  assert.equal((await suggestionCalls()).length, 1, "zero model calls on a fresh visit");
  await shots("suggestions-home-filled", { prepare: show("suggestions-home") });

  // Pressing Refresh again within the minute answers from the saved set (rate limit).
  await panel.getByTestId("suggestions-refresh").click();
  await panel.getByText(/so they were kept/).waitFor({ state: "attached" });
  assert.equal((await suggestionCalls()).length, 1, "same input within a minute: no model call");

  // Another range has its own (empty) saved set.
  await page.goto(`${BASE}/`);
  await page.getByTestId("suggestions-home").waitFor();
  assert.equal(await page.getByTestId("suggestions-home").getAttribute("data-state"), "empty");
});

test("suggestions: a stale note when the data changed, and Refresh writes new ones", async () => {
  // Make the saved 7-day set look as if it was written three hours ago from other numbers.
  const patched = await (
    await fetch(`${SUPABASE}/__patch`, {
      method: "POST",
      body: JSON.stringify({
        table: "ai_suggestions",
        match: { scope: "home", scope_key: "7d|previous" },
        set: { input_hash: "0".repeat(64), created_at: new Date(Date.now() - 3 * 3600_000).toISOString() },
      }),
    })
  ).json();
  assert.equal(patched.count, 1);

  const before = (await suggestionCalls()).length;
  await page.goto(`${BASE}/?range=7d`);
  const panel = page.getByTestId("suggestions-home");
  await panel.getByTestId("suggestions-stale").waitFor();
  assert.equal(await panel.getAttribute("data-state"), "stale");
  // Relative times are filled in by the browser just after load.
  await panel.getByTestId("suggestions-meta").getByText("3 hours ago").waitFor();
  assert.match(await panel.getByTestId("suggestions-meta").innerText(), /Updated 3 hours ago by you[\s\S]*Data has changed since these were written/);
  assert.equal((await suggestionCalls()).length, before, "a stale set is never regenerated by itself");
  await shots("suggestions-home-stale", { prepare: show("suggestions-home") });

  await panel.getByTestId("suggestions-refresh").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=suggestions-home]")?.getAttribute("data-state") === "saved");
  assert.equal((await suggestionCalls()).length, before + 1);
  assert.equal(await panel.getByTestId("suggestions-stale").count(), 0);
  assert.match(await panel.getByTestId("suggestion").first().innerText(), new RegExp(`\\(set ${before + 1}\\)`));
});

test("suggestions: an item gets its own, goes stale after an edit and refreshes", async () => {
  await page.goto(`${BASE}/items/new`);
  await page.fill("#title", "Suggestions test film");
  await page.fill("#idea", "Harry fits a wedge on the range.");
  await page.getByLabel("Goal", { exact: true }).fill("More wedge fittings");
  await Promise.all([page.waitForURL(/\/items\/[0-9a-f-]{36}$/), page.click("text=Create item")]);
  const id = page.url().split("/").pop();
  const panel = page.getByTestId("suggestions-item");
  await panel.waitFor();
  assert.equal(await panel.getAttribute("data-state"), "empty");
  // The section nav lists the new section.
  assert.ok(await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "How to improve" }).count());
  await shots("suggestions-item-empty", { prepare: show("suggestions-item") });

  const before = (await suggestionCalls()).length;
  await panel.getByTestId("suggestions-get").click();
  await panel.getByTestId("suggestions-list").waitFor();
  const calls = await suggestionCalls();
  assert.equal(calls.length, before + 1);
  assert.match(calls.at(-1).body.messages[0].content, /More wedge fittings/);
  assert.equal((await state()).ai_usage.find((u) => u.agent === "suggestions" && u.item_id === id)?.agent, "suggestions");

  await page.reload();
  await panel.getByTestId("suggestions-list").waitFor();
  assert.equal((await suggestionCalls()).length, before + 1, "zero model calls on reload");
  await shots("suggestions-item-filled", { prepare: show("suggestions-item") });

  // Change the item: the saved set is now out of date, and nothing regenerates by itself.
  await page.selectOption('select[aria-label="Status"]', "Planned");
  await page.getByTestId("status-saved").waitFor();
  await page.reload();
  await panel.getByTestId("suggestions-stale").waitFor();
  assert.equal((await suggestionCalls()).length, before + 1);
  await shots("suggestions-item-stale", { prepare: show("suggestions-item") });

  // Over the double-click guard, Refresh writes a new set from the new data.
  await page.waitForTimeout(10_500);
  await panel.getByTestId("suggestions-refresh").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=suggestions-item]")?.getAttribute("data-state") === "saved");
  assert.equal((await suggestionCalls()).length, before + 2);
  assert.match((await suggestionCalls()).at(-1).body.messages[0].content, /"status":"Planned"/);
});

test("suggestions: the calendar has a panel, and nothing loads the model", async () => {
  const before = (await suggestionCalls()).length;
  await page.goto(`${BASE}/calendar`);
  const panel = page.getByTestId("suggestions-calendar");
  await panel.waitFor();
  assert.equal(await panel.getAttribute("data-state"), "empty");
  await panel.getByTestId("suggestions-get").click();
  await panel.getByTestId("suggestions-list").waitFor();
  assert.match((await suggestionCalls()).at(-1).body.messages[0].content, /empty_weeks/);
  await page.reload();
  await panel.getByTestId("suggestions-list").waitFor();
  assert.equal((await suggestionCalls()).length, before + 1);
});

test("suggestions: without migration 0005 the panel says so calmly and the pages keep working", async () => {
  await fetch(`${SUPABASE}/__table?name=ai_suggestions&missing=1`, { method: "POST" });
  try {
    await page.goto(`${BASE}/?range=7d`);
    await page.getByTestId("performance").waitFor();
    const panel = page.getByTestId("suggestions-home");
    assert.match(await panel.getByTestId("suggestions-missing").innerText(), /aren't set up yet\. Run migration 0005/);
    assert.equal(await panel.getByRole("button").count(), 0);
    assert.ok(await page.getByTestId("kpi-total-sales").isVisible());
    await page.goto(`${BASE}/calendar`);
    await page.getByTestId("suggestions-missing").waitFor();
  } finally {
    await fetch(`${SUPABASE}/__table?name=ai_suggestions&missing=0`, { method: "POST" });
  }
});

test("suggestions: not connected sources are saved as a note without calling the model", async () => {
  const before = (await suggestionCalls()).length;
  // Cookies are per host, so the session usually carries over to this server; sign in if it doesn't.
  await page.goto(`${BARE}/?range=90d&compare=none`);
  if (new URL(page.url()).pathname === "/login") {
    await page.fill("#email", EMAIL);
    await page.fill("#password", PASSWORD);
    await Promise.all([page.waitForURL(new RegExp(`^${BARE}/`)), page.click("button:text('Sign in')")]);
    await page.goto(`${BARE}/?range=90d&compare=none`);
  }
  const panel = page.getByTestId("suggestions-home");
  await panel.getByTestId("suggestions-get").click();
  await panel.getByTestId("suggestions-note").waitFor();
  assert.match(await panel.getByTestId("suggestions-note").innerText(), /Neither Shopify nor Meta Ads/);
  assert.equal((await suggestionCalls()).length, before);
});
