// End-to-end tests against the real built app, with Supabase and Claude replaced by e2e/mock-*.mjs.
// Plain node:test + playwright (resolved globally); tracing is not enabled.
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
const SHOTS = process.env.E2E_SHOTS_DIR;
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, CLAUDE, SHOTS })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, context, page;
const itemUrls = {};

before(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 1, acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
});
after(async () => {
  await browser?.close();
});

/** Saves full-page (or viewport-only) screenshots at desktop and mobile sizes. */
async function shot(name, { fullPage = true, prepare } = {}) {
  await page.waitForLoadState("networkidle");
  for (const [prefix, size] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
    await page.setViewportSize(size);
    if (prepare) await prepare();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOTS, `${prefix}-${name}.png`), fullPage });
  }
  await page.setViewportSize(DESKTOP);
}

async function createItem({ title, category, productLine, idea, shootDate, shootLocation, deliverables }) {
  await page.goto(`${BASE}/items/new`);
  await page.fill("#title", title);
  await page.selectOption("#category", category);
  await page.selectOption("#product_line", productLine);
  await page.fill("#idea", idea);
  if (shootDate) await page.fill("#shoot_date", shootDate);
  if (shootLocation) await page.fill("#shoot_location", shootLocation);
  if (deliverables) await page.fill("#deliverables", deliverables);
  await Promise.all([page.waitForURL(/\/items\/[0-9a-f-]{36}$/), page.click("text=Create item")]);
  return page.url();
}

async function setStatus(status) {
  await page.selectOption('select[aria-label="Status"]', status);
  await page.waitForFunction(() => !document.querySelector('select[aria-label="Status"]').disabled);
  // The control must confirm that it saved.
  await page.getByTestId("status-saved").waitFor();
}

const section = (title) =>
  page.locator("section[data-section]", { has: page.getByRole("heading", { name: title, exact: true }) });
const toast = (text) => page.locator("[data-toast]", { hasText: text });
const claudeRequests = async () => (await fetch(`${CLAUDE}/__requests`)).json();

/** Viewport screenshot without waiting for the network to settle (for in-progress states). */
async function quickShot(name, size) {
  await page.setViewportSize(size);
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOTS, name) });
}

/** A calendar date `days` from today in the app's default time zone (America/New_York). */
function isoInDays(days) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const JUNIOR_SHOOT = isoInDays(13);

test("unauthenticated visitors are redirected to /login", async () => {
  for (const p of ["/", "/items", "/brand", "/settings", "/items/new"]) {
    await page.goto(`${BASE}${p}`);
    assert.equal(new URL(page.url()).pathname, "/login", `${p} should redirect`);
  }
  const api = await page.request.post(`${BASE}/api/items/00000000-0000-0000-0000-000000000000/generate`, {
    data: {},
    maxRedirects: 0,
  });
  assert.ok(api.status() >= 300 && api.status() < 400, `API should redirect, got ${api.status()}`);
  await page.goto(`${BASE}/login`);
  await shot("login");
});

test("wrong password shows an error", async () => {
  await page.goto(`${BASE}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", "definitely-not-the-password");
  await page.click("button:text('Sign in')");
  await page.waitForURL(/\/login\?error=/);
  assert.match(await page.locator("p[role=alert]").innerText(), /Invalid email or password/);
  await shot("login-error");
});

test("sign in lands on home", async () => {
  await page.goto(`${BASE}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL(`${BASE}/`), page.click("button:text('Sign in')")]);
  await page.getByRole("heading", { name: "Home", exact: true }).waitFor();
  assert.ok(await page.getByText("AI spend this month").isVisible());
  assert.ok(await page.getByText("No upcoming shoot dates set.").isVisible());
  await shot("home-empty");
  await page.goto(`${BASE}/items`);
  assert.ok(await page.getByRole("link", { name: "Create your first item" }).isVisible(), "items empty state");
  await shot("items-empty");
  // Signed-in users are bounced away from /login.
  await page.goto(`${BASE}/login`);
  assert.equal(new URL(page.url()).pathname, "/");
});

test("new item form and item creation", async () => {
  await page.goto(`${BASE}/items/new`);
  await shot("items-new");
  // Validation error path: whitespace-only title passes the browser check but fails the schema.
  await page.fill("#title", "   ");
  await page.click("text=Create item");
  await page.waitForURL(/\/items\/new\?error=/);
  assert.match(await page.locator("p[role=alert]").innerText(), /Title is required/);

  itemUrls.hero = await createItem({
    title: "Wedge launch hero film",
    category: "Commercial",
    productLine: "Wedges",
    idea: "A founder-led film showing why Harry Taylor wedges are the most credible in golf: full swings, chips, bunker shots and turf interaction.",
    shootDate: "2027-03-12",
    shootLocation: "Members' practice area",
    deliverables: "30s hero, 15s cutdown, vertical social",
  });
  assert.ok(await page.getByRole("heading", { name: "Wedge launch hero film" }).isVisible());
  await shot("items-detail-before");

  itemUrls.junior = await createItem({
    title: "Junior Sets Commercial",
    category: "Commercial",
    productLine: "Junior Sets",
    idea: "Show the path from beginner to competitor; fitting by height, strength and skill.",
    shootDate: JUNIOR_SHOOT,
    shootLocation: "Club practice ground",
    deliverables: "30s hero, 6s bumpers",
  });
  await setStatus("Planned");

  itemUrls.gloves = await createItem({
    title: "Accessories gift guide email",
    category: "Email",
    productLine: "Gloves and Accessories",
    idea: "AAA Cabretta leather and multi-pack value.",
  });
  await setStatus("Shooting");

  itemUrls.uni = await createItem({
    title: "HT University launch teaser",
    category: "Organic video",
    productLine: "HT University",
    idea: "Education before promotion: a teaser for the first lesson.",
  });
  await setStatus("Live");
});

test("items list shows mixed statuses and filters", async () => {
  await page.goto(`${BASE}/items`);
  await page.getByText("Wedge launch hero film").waitFor();
  for (const [t, s] of [
    ["Wedge launch hero film", "Idea"],
    ["Junior Sets Commercial", "Planned"],
    ["Accessories gift guide email", "Shooting"],
    ["HT University launch teaser", "Live"],
  ]) {
    const row = page.locator("#items-list > li", { hasText: t });
    assert.ok(await row.getByText(s, { exact: true }).isVisible(), `${t} should be ${s}`);
  }
  await shot("items-list");
  const statusChips = page.getByRole("list", { name: "Filter by status" });
  await Promise.all([page.waitForURL(/status=Live/), statusChips.getByRole("link", { name: "Live" }).click()]);
  assert.equal(await page.locator("#items-list > li").count(), 1);
  assert.equal(await statusChips.locator('[aria-current="true"]').innerText(), "Live");
  await page.goto(`${BASE}/items?category=Search+ad`);
  assert.ok(await page.getByText("Nothing matches these filters").isVisible(), "filtered empty state");
  await page.goto(`${BASE}/`);
  await page.getByRole("heading", { name: "Home", exact: true }).waitFor();
  // Hero shows the next shoot with a human date and countdown.
  const hero = page.locator("section[aria-labelledby=next-h]");
  assert.ok(await hero.getByRole("link", { name: "Junior Sets Commercial" }).isVisible(), "next shoot in hero");
  assert.match(await hero.innerText(), /in 13 days/);
  assert.ok(await page.locator("#upcoming").getByText("Wedge launch hero film").isVisible(), "upcoming shoot listed on home");
  // Pipeline counts link to the filtered list.
  assert.equal(await page.getByRole("link", { name: "1 Planned" }).getAttribute("href"), "/items?status=Planned");
  await shot("home");
});

test("generate all sections", async () => {
  await fetch(`${CLAUDE}/__reset`);
  await page.goto(itemUrls.hero);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page.getByText("Nobody has designed more wedges").waitFor();
  await toast("Concept, locations and shot list are ready").waitFor();
  await section("Locations").getByText("Option 3").waitFor();
  await section("Brand check").getByText("Flagged").first().waitFor();
  assert.equal(await section("Shot list").locator("tr[data-shot-row]").count(), 8);
  assert.equal(await section("Shot list").locator("[data-shot-card]").count(), 8);
  // Totals: must-have, nice-to-have and overall, formatted for humans.
  const totals = await page.getByTestId("shot-totals").innerText();
  assert.match(totals, /Must-have\s+1 h 15 min/i);
  assert.match(totals, /Nice-to-have\s+40 min/i);
  assert.match(totals, /Total\s+1 h 55 min/i);
  const reqs = await claudeRequests();
  assert.equal(reqs.length, 2, "creative director + brand guardian");
  assert.equal(reqs[0].body.model, "claude-sonnet-5-5");
  assert.equal(reqs[1].body.model, "claude-haiku-5-5");
  assert.ok(reqs[0].body.system[0].cache_control, "system prompt is cache-marked");
  await shot("items-detail-after");
  await shot("items-detail-after-top", { fullPage: false, prepare: () => page.evaluate(() => window.scrollTo(0, 0)) });
  const scrollTo = (id) => () => page.evaluate((i) => document.getElementById(i).scrollIntoView(), id);
  await shot("items-detail-concept", { fullPage: false, prepare: scrollTo("concept") });
  await shot("items-detail-locations", { fullPage: false, prepare: scrollTo("locations") });
  await shot("items-detail-shotlist", { fullPage: false, prepare: scrollTo("shot-list") });
  await shot("items-detail-brandcheck", { fullPage: false, prepare: scrollTo("brand-check") });
  // No sideways scrolling on a phone.
  await page.setViewportSize(MOBILE);
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    "item page fits a 390px screen",
  );
  await page.setViewportSize(DESKTOP);
  await page.goto(`${BASE}/`);
  assert.doesNotMatch(await page.locator("#spend-h + *").first().innerText(), /\$0\.00 of/, "spend recorded");
});

test("regenerate one section with an instruction", async () => {
  await fetch(`${CLAUDE}/__reset`);
  await page.goto(itemUrls.hero);
  const concept = section("Concept");
  await fetch(`${CLAUDE}/__delay?ms=1500`);
  await concept.getByRole("button", { name: "Regenerate", exact: true }).click();
  await concept.getByLabel("What should change?").fill("lean harder on Harry's Tour story");
  await quickShot("desktop-items-detail-regenerate.png", DESKTOP);
  await concept.getByRole("button", { name: "Regenerate concept" }).click();
  // In-progress state: the section says what is happening and buttons are disabled.
  await concept.getByText("Creative Director is writing the concept").waitFor();
  assert.ok(await page.getByRole("button", { name: "Regenerate all" }).isDisabled(), "generate disabled while busy");
  await quickShot("desktop-items-detail-generating.png", DESKTOP);
  await concept.getByText("Adjusted per: lean harder on Harry's Tour story").waitFor();
  await toast("Concept regenerated").waitFor();
  await fetch(`${CLAUDE}/__delay?ms=0`);
  const reqs = await claudeRequests();
  const cd = reqs.find((r) => r.body.output_config?.format?.schema?.properties?.concept);
  assert.deepEqual(Object.keys(cd.body.output_config.format.schema.properties), ["concept"]);
  assert.match(JSON.stringify(cd.body.messages), /lean harder on Harry/);
  // Other sections are untouched.
  assert.equal(await section("Shot list").locator("tr[data-shot-row]").count(), 8);
});

test("edit and save a shot-list row", async () => {
  await page.goto(itemUrls.hero);
  const shots = section("Shot list");
  await shots.getByRole("button", { name: "Edit", exact: true }).click();
  const editors = shots.locator("[data-shot-editor]");
  assert.equal(await editors.count(), 8);
  await editors.first().getByLabel("Scene").fill("Practice green, blue hour");
  await editors.nth(1).getByLabel("Priority").selectOption("nice");
  await shot("items-detail-shotlist-edit", {
    fullPage: false,
    prepare: () => page.evaluate(() => document.getElementById("shot-list").scrollIntoView()),
  });
  // Mobile edit form fits the screen too.
  await page.setViewportSize(MOBILE);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "editor fits 390px");
  await page.setViewportSize(DESKTOP);
  await shots.getByRole("button", { name: "Save changes" }).click();
  await toast("Shot list saved").waitFor();
  // Back to the read view, showing the new must/nice split.
  assert.equal(await shots.locator("[data-shot-editor]").count(), 0);
  assert.match(await page.getByTestId("shot-totals").innerText(), /Nice-to-have\s+55 min/i);
  await page.reload();
  await section("Shot list").getByRole("button", { name: "Edit", exact: true }).click();
  const after = section("Shot list").locator("[data-shot-editor]");
  assert.equal(await after.first().getByLabel("Scene").inputValue(), "Practice green, blue hour");
  assert.equal(await after.nth(1).getByLabel("Priority").inputValue(), "nice");
});

test("change status persists", async () => {
  await page.goto(itemUrls.hero);
  await setStatus("Editing");
  await toast("Status set to Editing").waitFor();
  await page.reload();
  assert.equal(await page.locator('select[aria-label="Status"]').inputValue(), "Editing");
  await page.goto(`${BASE}/items?status=Editing`);
  assert.ok(await page.getByText("Wedge launch hero film").isVisible());
  await setStatus_back();
});
async function setStatus_back() {
  await page.goto(itemUrls.hero);
  await setStatus("Planned");
}

test("PDF export returns a PDF", async () => {
  await page.goto(itemUrls.hero);
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("a:text('Export PDF')")]);
  assert.match(download.suggestedFilename(), /wedge-launch-hero-film-brief\.pdf$/);
  const file = path.join(SHOTS, "brief.pdf");
  await download.saveAs(file);
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  assert.ok(bytes.length > 2000, "PDF has content");
  // Render the pages to PNG for visual review when poppler is installed.
  try {
    execSync(`pdftoppm -png -r 80 "${file}" "${path.join(SHOTS, "brief-page")}"`);
  } catch {
    // pdftoppm is optional.
  }
});

test("brand page edit", async () => {
  await page.goto(`${BASE}/brand`);
  // Read view by default: the markdown is rendered, not shown raw.
  await page.getByRole("heading", { name: "Harry Taylor Golf: Advertising Creative Brief" }).waitFor();
  assert.ok(await page.getByRole("heading", { name: "Do Not" }).isVisible());
  await shot("brand");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const box = page.getByLabel("Brand vision markdown");
  assert.match(await box.inputValue(), /Harry Taylor Golf: Advertising Creative Brief/);
  await shot("brand-edit", { fullPage: false });
  await box.fill((await box.inputValue()) + "\n\n## E2E Note\nKeep it human.\n");
  await Promise.all([page.waitForURL(/saved=1/), page.click("button:text('Save brand vision')")]);
  await toast("Brand vision saved").waitFor();
  await page.getByRole("heading", { name: "E2E Note" }).waitFor();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  assert.match(await page.getByLabel("Brand vision markdown").inputValue(), /E2E Note/);
  await page.fill('textarea[name="content"]', "   ");
  await page.click("button:text('Save brand vision')");
  await page.waitForURL(/error=/);
  assert.ok(await page.getByText("Brand vision cannot be empty").isVisible());
});

test("settings cap edit", async () => {
  await page.goto(`${BASE}/settings`);
  assert.equal(await page.locator("#cap").inputValue(), "200");
  await page.fill("#cap", "150");
  await Promise.all([page.waitForURL(/saved=1/), page.click("button:text('Save cap')")]);
  assert.equal(await page.locator("#cap").inputValue(), "150");
  await shot("settings");
});

test("spend cap of 0 refuses generation without calling Claude", async () => {
  await page.goto(`${BASE}/settings`);
  await page.fill("#cap", "0");
  await Promise.all([page.waitForURL(/saved=1/), page.click("button:text('Save cap')")]);
  await fetch(`${CLAUDE}/__reset`);
  await page.goto(itemUrls.gloves);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const alert = page.locator("p[role=alert]");
  await alert.waitFor();
  assert.match(await alert.innerText(), /Monthly AI spend cap reached/);
  assert.equal((await claudeRequests()).length, 0, "no call reaches the model");
  await toast("Monthly AI spend cap reached").waitFor();
  await shot("items-detail-cap-reached", { fullPage: false, prepare: () => page.evaluate(() => window.scrollTo(0, 0)) });
  await page.goto(`${BASE}/`);
  assert.ok(await page.getByText("Cap reached. AI generation is paused.").isVisible());
  // Restore a sensible cap.
  await page.goto(`${BASE}/settings`);
  await page.fill("#cap", "200");
  await Promise.all([page.waitForURL(/saved=1/), page.click("button:text('Save cap')")]);
});

test("filtered items list shows an empty state", async () => {
  await page.goto(`${BASE}/items?status=Shooting&product_line=Brand`);
  await page.getByText("Nothing matches these filters").waitFor();
  await shot("items-list-filtered-empty");
});

test("set-password page renders for a signed-in user", async () => {
  await page.goto(`${BASE}/set-password`);
  await page.getByRole("heading", { name: "Set your password" }).waitFor();
  await shot("set-password");
});

test("sign out returns to login and locks the app", async () => {
  await page.goto(`${BASE}/`);
  await Promise.all([page.waitForURL(`${BASE}/login`), page.click("button:text('Sign out')")]);
  await page.goto(`${BASE}/items`);
  assert.equal(new URL(page.url()).pathname, "/login");
});
