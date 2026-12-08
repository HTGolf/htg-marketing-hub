// Named so it runs after instagram.test.mjs (node --test sorts files): it publishes, and the app caches the account quota for 10 minutes.
// End-to-end tests for the Instagram planner and on-time publishing (migration 0014): the Plan calendar, drafts on
// days, drag to move (a scheduled post keeps its approval and time of day), "+ New post on this day", the profile
// grid preview, and turning on the Supabase pg_cron job that calls the publisher every minute.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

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
const META = process.env.E2E_META_URL;
const CRON_SECRET = process.env.E2E_CRON_SECRET;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "instagram-plan");
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, SUPABASE, META, CRON_SECRET })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });
const FILES = path.join(SHOTS, "..", "instagram-plan-files");
fs.mkdirSync(FILES, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const json = { "Content-Type": "application/json" };
const LA = "America/Los_Angeles";

let browser, context, page;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const patch = (table, match, set) => fetch(`${SUPABASE}/__patch`, { method: "POST", headers: json, body: JSON.stringify({ table, match, set }) });
const tableMissing = (name, missing) => fetch(`${SUPABASE}/__table?name=${name}&missing=${missing ? 1 : 0}`, { method: "POST" });
const igSet = (body) => fetch(`${META}/__ig`, { method: "POST", headers: json, body: JSON.stringify(body) });
const cron = () => fetch(`${BASE}/api/cron/instagram`, { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
const postRow = async (id) => (await state()).instagram_posts.find((p) => p.id === id);
const laDate = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: LA }).format(ms);
const laTime = (iso) => new Intl.DateTimeFormat("en-GB", { timeZone: LA, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** plan/<name>-1440.png and -390.png at device scale 2; the page must not scroll sideways at either width. */
async function shots(name, { fullPage = true, before: prepare } = {}) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    if (prepare) await prepare(size);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`), fullPage });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(wide, false, `${name} fits ${size.width}px`);
  }
  await page.setViewportSize(DESKTOP);
}

async function signIn(p) {
  await p.goto(`${BASE}/login`);
  await p.fill("#email", EMAIL);
  await p.fill("#password", PASSWORD);
  await Promise.all([p.waitForURL(`${BASE}/`), p.click("button:text('Sign in')")]);
}

async function photo(name, width, height, hue) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,40%)"/><stop offset="1" stop-color="hsl(${hue + 40},55%,18%)"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${width * 0.5}" cy="${height * 0.55}" r="${Math.min(width, height) * 0.2}" fill="#f4f1ea"/>
    <text x="${width * 0.08}" y="${height * 0.16}" font-family="sans-serif" font-weight="700" font-size="${Math.round(height * 0.09)}" fill="#ffffff">${name}</text></svg>`;
  const file = path.join(FILES, `${name}.jpg`);
  fs.writeFileSync(file, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
  return file;
}

/** A draft with one photo and a caption, optionally planned for a day; returns its id. */
async function draft({ caption, file, plannedFor }) {
  const res = await page.request.post(`${BASE}/api/instagram/posts`, { data: plannedFor ? { plannedFor } : {} });
  assert.equal(res.status(), 200, await res.text());
  const { id } = await res.json();
  await page.goto(`${BASE}/instagram/${id}`);
  await page.getByTestId("ig-upload").setInputFiles(file);
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ig-media]").length === 1);
  await page.getByTestId("ig-caption").fill(caption);
  await page.getByTestId("ig-save").click();
  await page.getByTestId("unsaved").waitFor({ state: "detached" });
  return id;
}

async function approve(id, action, body = {}) {
  const prep = await (await page.request.post(`${BASE}/api/instagram/posts/${id}/prepare`)).json();
  const res = await page.request.post(`${BASE}/api/instagram/posts/${id}/${action}`, { data: { ...body, hash: prep.hash } });
  assert.equal(res.status(), 200, await res.text());
}

/**
 * HTML5 drag and drop: the browser's own drag events with a shared DataTransfer (headless pointer drags are flaky).
 * The drop only lands if the target's dragover accepted it, like a real drag.
 */
async function drag(source, target) {
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  await source.dispatchEvent("dragstart", { dataTransfer });
  await target.dispatchEvent("dragenter", { dataTransfer });
  const accepted = await target.evaluate((el, dt) => !el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt })), dataTransfer);
  assert.ok(accepted, "the day accepts the drop");
  await target.dispatchEvent("drop", { dataTransfer });
  await source.dispatchEvent("dragend", { dataTransfer });
}

const files = {};
const today = laDate(Date.now());
// Every planned day sits in one month grid: the week after tomorrow, or the start of next month if that crosses over.
const base = addDays(today, 2).slice(0, 7) === addDays(today, 9).slice(0, 7) ? addDays(today, 2) : `${addDays(today, 32).slice(0, 7)}-02`;
const month = base.slice(0, 7);
const ids = {};

before(async () => {
  files.wedge = await photo("Wedge", 1200, 1500, 140);
  files.junior = await photo("Junior", 1200, 1500, 340);
  files.glove = await photo("Glove", 1200, 1200, 210);
  files.range = await photo("Range", 1500, 1200, 30);
  files.fresh = await photo("Fresh", 1200, 1500, 260);
  await igSet({ reset: true });
  await fetch(`${SUPABASE}/__clear?tables=instagram_posts,instagram_post_media,instagram_scheduler,cron_jobs`, { method: "POST" });
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 2 });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => assert.fail(`unexpected browser dialog: ${d.message()}`));
  await signIn(page);
});
after(async () => {
  await igSet({ reset: true });
  await fetch(`${SUPABASE}/__reset`, { method: "POST" });
  await browser?.close();
});

test("plan: before migration 0014 the planner says what to run and nothing breaks", async () => {
  await tableMissing("instagram_scheduler", true);
  try {
    await page.goto(`${BASE}/instagram/plan`);
    await page.getByTestId("plan-grid").waitFor();
    assert.match(await page.getByTestId("scheduler-setup").innerText(), /migration 0014/);
    assert.equal(await page.getByTestId("scheduler-on").count(), 0);
    const api = await page.request.post(`${BASE}/api/instagram/scheduler`);
    assert.equal(api.status(), 503);
    assert.equal((await api.json()).code, "setup");
  } finally {
    await tableMissing("instagram_scheduler", false);
  }
});

test("plan: drafts on days, a scheduled and a posted post, drag to move, grid preview", async () => {
  ids.wedge = await draft({ caption: "Wedge Wednesday: three shots you can learn this week. #golf", file: files.wedge, plannedFor: { date: base, time: "09:00" } });
  ids.junior = await draft({ caption: "Junior sets are back in stock in every size.", file: files.junior, plannedFor: { date: addDays(base, 3), time: "12:00" } });
  ids.glove = await draft({ caption: "How to make a glove last a whole season.", file: files.glove });
  ids.range = await draft({ caption: "Range day with the team. Who's out this weekend?", file: files.range });
  await approve(ids.range, "schedule", { date: addDays(base, 1), time: "18:30" });
  ids.posted = await draft({ caption: "Fresh grips, fresh season.", file: files.fresh });
  await approve(ids.posted, "publish");
  assert.equal((await postRow(ids.posted)).status, "published");

  // Planned drafts carry their day; the composer says so and schedules for that day by default.
  assert.equal(laDate(Date.parse((await postRow(ids.wedge)).planned_at)), base);
  await page.goto(`${BASE}/instagram/${ids.wedge}`);
  assert.match(await page.getByTestId("planned-note").innerText(), /^Planned for .+ 9:00 AM (PST|PDT)\. Nothing goes out until someone presses Schedule/);
  await page.getByTestId("ig-schedule").click();
  assert.equal(await page.getByTestId("schedule-date").inputValue(), base);
  assert.equal(await page.getByTestId("schedule-time").inputValue(), "09:00");
  await page.keyboard.press("Escape");

  await page.goto(`${BASE}/instagram/plan?month=${month}`);
  const grid = page.getByTestId("plan-grid");
  const chip = (id) => grid.locator(`[data-testid=plan-chip][data-post="${id}"]`);
  const cell = (date) => grid.locator(`[data-day="${date}"]`);
  await chip(ids.wedge).waitFor();
  assert.equal(await cell(base).locator(`[data-post="${ids.wedge}"]`).getAttribute("data-kind"), "planned");
  assert.equal(await cell(addDays(base, 1)).locator(`[data-post="${ids.range}"]`).getAttribute("data-kind"), "scheduled");
  assert.equal(await cell(addDays(base, 3)).locator(`[data-post="${ids.junior}"]`).getAttribute("data-kind"), "planned");
  assert.equal(await page.getByTestId("plan-unplanned-post").count(), 1, "the glove draft waits for a day");

  // Drag the waiting draft onto a day: planned for 9:00 that day.
  await drag(page.getByTestId("plan-unplanned-post"), cell(addDays(base, 5)));
  await cell(addDays(base, 5)).locator(`[data-post="${ids.glove}"]`).waitFor();
  let row = await postRow(ids.glove);
  assert.equal(laDate(Date.parse(row.planned_at)), addDays(base, 5));
  assert.equal(laTime(row.planned_at), "09:00");
  assert.equal(row.status, "draft");
  assert.equal(await page.getByTestId("plan-unplanned-post").count(), 0);

  // Drag the scheduled post two days later: same 6:30 pm, still scheduled, same approval.
  const beforeMove = await postRow(ids.range);
  await drag(chip(ids.range), cell(addDays(base, 3)));
  await cell(addDays(base, 3)).locator(`[data-post="${ids.range}"]`).waitFor();
  row = await postRow(ids.range);
  assert.equal(row.status, "scheduled");
  assert.equal(laDate(Date.parse(row.scheduled_at)), addDays(base, 3));
  assert.equal(laTime(row.scheduled_at), "18:30");
  assert.equal(row.approved_hash, beforeMove.approved_hash, "moving the day doesn't change what was approved");
  assert.equal(row.scheduled_by, beforeMove.scheduled_by);
  await page.locator("[data-toast]", { hasText: "Moved. It goes out" }).waitFor();

  // The API refuses past days, posted posts and published moves.
  assert.equal((await page.request.put(`${BASE}/api/instagram/posts/${ids.wedge}/plan`, { data: { date: addDays(today, -1), time: "09:00" } })).status(), 400);
  assert.equal((await page.request.put(`${BASE}/api/instagram/posts/${ids.posted}/plan`, { data: { date: addDays(today, 3), time: "09:00" } })).status(), 409);
  assert.equal((await page.request.put(`${BASE}/api/instagram/posts/${ids.range}/plan`, { data: { clear: true } })).status(), 409);

  // The profile grid preview: upcoming first (latest first), then posted.
  const tiles = page.getByTestId("plan-grid-preview").locator("li a");
  assert.equal(await tiles.count(), 5);
  assert.match(await tiles.first().getAttribute("aria-label"), /^Planned: How to make a glove last/);
  assert.match(await tiles.last().getAttribute("aria-label"), /^Posted: Fresh grips/);

  // The selected day lists its posts.
  await cell(addDays(base, 3)).getByRole("button", { name: /^Show / }).click();
  assert.equal(await page.getByTestId("plan-day").getAttribute("data-date"), addDays(base, 3));
  assert.equal(await page.getByTestId("plan-day-post").count(), 2);

  // Toasts gone, so the screenshots show the page itself.
  await page.locator("[data-toast]").first().waitFor({ state: "detached", timeout: 10000 }).catch(() => null);
  await page.waitForFunction(() => !document.querySelector("[data-toast]"), null, { timeout: 10000 }).catch(() => null);
  await shots("plan");

  // Unscheduling keeps it on the plan, as a draft on the same day and time.
  assert.equal((await page.request.delete(`${BASE}/api/instagram/posts/${ids.range}/schedule`)).status(), 200);
  row = await postRow(ids.range);
  assert.equal(row.status, "draft");
  assert.equal(laDate(Date.parse(row.planned_at)), addDays(base, 3));
  assert.equal(laTime(row.planned_at), "18:30");
  await approve(ids.range, "schedule", { date: addDays(base, 3), time: "18:30" });

  // The main calendar shows planned drafts too.
  await page.goto(`${BASE}/calendar?month=${month}`);
  assert.match(await page.locator(`[data-bar="instagram:${ids.wedge}"]`).getAttribute("aria-label"), /^Instagram draft: Wedge Wednesday/);
});

test("plan: New post on this day starts a draft planned for it", async () => {
  const day = addDays(base, 6);
  await page.goto(`${BASE}/instagram/plan?month=${month}`);
  await page.getByTestId("plan-grid").locator(`[data-day="${day}"]`).getByRole("button", { name: /^Show / }).click();
  await Promise.all([page.waitForURL(/\/instagram\/[0-9a-f-]{36}$/), page.getByTestId("plan-day-new").click()]);
  const id = new URL(page.url()).pathname.split("/").pop();
  const row = await postRow(id);
  assert.equal(laDate(Date.parse(row.planned_at)), day);
  assert.equal(laTime(row.planned_at), "09:00");
  // The composer's own plan row moves it, and takes it off the plan.
  await page.getByTestId("plan-date").fill(addDays(day, 1));
  await page.getByTestId("plan-time").fill("16:15");
  await page.getByTestId("plan-save").click();
  await page.locator("[data-toast]", { hasText: "Planned" }).waitFor();
  assert.equal(laTime((await postRow(id)).planned_at), "16:15");
  await page.getByTestId("plan-clear").click();
  await page.getByTestId("plan-clear").waitFor({ state: "detached" });
  assert.equal((await postRow(id)).planned_at, null);
  await page.request.delete(`${BASE}/api/instagram/posts/${id}`);
});

test("plan: turn on on-time publishing; the job calls the publisher with the secret and its heartbeat shows", async () => {
  await page.goto(`${BASE}/instagram/plan?month=${month}`);
  const panel = page.getByTestId("scheduler-panel");
  assert.equal(await panel.getAttribute("data-state"), "off");
  assert.match(await page.getByTestId("scheduler-text").innerText(), /runs once a day/);
  await panel.screenshot({ path: path.join(SHOTS, "scheduler-off-1440.png") });

  await page.getByTestId("scheduler-on").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=scheduler-panel]")?.getAttribute("data-state") === "on");
  const s = await state();
  assert.equal(s.cron_jobs.length, 1);
  assert.equal(s.cron_jobs[0].schedule, "* * * * *");
  assert.equal(s.cron_jobs[0].url, "https://hub.htg-e2e.test/api/cron/instagram");
  assert.equal(s.cron_jobs[0].secret, CRON_SECRET, "the job sends the hub's CRON_SECRET");
  assert.equal(s.instagram_scheduler[0].enabled, true);
  const serviceLog = await (await fetch(`${SUPABASE}/__service-log`)).json();
  assert.ok(serviceLog.some((l) => l.service && l.table === "rpc/instagram_scheduler_enable"), "set up with the service role");

  // What the job does every minute: call the publisher. A due post goes out and the heartbeat updates.
  await patch("instagram_posts", { id: ids.range }, { scheduled_at: new Date(Date.now() - 30_000).toISOString() });
  const result = await (await cron()).json();
  assert.equal(result.published, 1, JSON.stringify(result));
  assert.equal((await postRow(ids.range)).status, "published");
  const beat = (await state()).instagram_scheduler[0];
  assert.ok(Date.now() - Date.parse(beat.last_check_at) < 60_000);
  assert.equal(beat.last_result.published, 1);

  await page.goto(`${BASE}/instagram/plan?month=${month}`);
  assert.match(await page.getByTestId("scheduler-text").innerText(), /publish automatically within about a minute of their time\. Last check just now/);
  await page.getByTestId("scheduler-panel").screenshot({ path: path.join(SHOTS, "scheduler-on-1440.png") });
  // The composer and the posts list promise the same.
  await page.goto(`${BASE}/instagram/${ids.wedge}`);
  assert.match(await page.getByTestId("cadence-note").innerText(), /go out automatically within about a minute/);
  await page.getByTestId("ig-schedule").click();
  assert.match(await page.getByTestId("goes-out-note").innerText(), /^Goes out within about a minute of /);
  await page.keyboard.press("Escape");
  await page.goto(`${BASE}/instagram`);
  assert.match(await page.getByTestId("ig-cadence").innerText(), /within about a minute/);

  // A job that stops checking in is called out, and the promise falls back to the daily check.
  await patch("instagram_scheduler", { id: 1 }, { last_check_at: new Date(Date.now() - 3 * 3600_000).toISOString(), enabled_at: new Date(Date.now() - 86_400_000).toISOString() });
  await page.goto(`${BASE}/instagram/plan?month=${month}`);
  assert.equal(await page.getByTestId("scheduler-panel").getAttribute("data-state"), "stale");
  assert.match(await page.getByTestId("scheduler-text").innerText(), /last heard from it 3 hours ago/);

  // Turning it off removes the job.
  await page.getByTestId("scheduler-off").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=scheduler-panel]")?.getAttribute("data-state") === "off");
  assert.equal((await state()).cron_jobs.length, 0);
});
