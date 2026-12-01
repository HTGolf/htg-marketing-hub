// End-to-end tests against the real built app, with Supabase and Claude replaced by e2e/mock-*.mjs.
// Plain node:test + playwright (resolved globally); tracing is not enabled.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import * as fx from "./metrics-fixture.mjs";
import * as mockMeta from "./mock-meta.mjs";
import * as mockShopify from "./mock-shopify.mjs";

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
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1), acceptDownloads: true });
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
const SUPABASE = process.env.E2E_SUPABASE_URL;
const monthOf = (iso) => iso.slice(0, 7);
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthTitle = (iso) => `${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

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

test("command field: Ctrl+K focuses it and Enter opens the assistant with the text", async () => {
  await page.goto(`${BASE}/items`);
  // The shortcut is wired up on hydration; pressing before that does nothing.
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Control+K");
  const field = page.getByRole("textbox", { name: "Ask the assistant or search" });
  assert.ok(await field.evaluate((el) => el === document.activeElement), "focused by the shortcut");
  await field.fill("Plan a bunker shot for the wedge film");
  await Promise.all([page.waitForURL(/\/assistant/), field.press("Enter")]);
  const composer = page.getByLabel("Message the assistant");
  await page.waitForFunction(() => document.querySelector("#assistant-input")?.value === "Plan a bunker shot for the wedge film");
  assert.equal(await composer.inputValue(), "Plan a bunker shot for the wedge film");
  // A new chat, nothing sent yet, and the URL tidied so a reload does not refill it.
  assert.equal((await page.getByTestId("chat-title").innerText()).trim(), "New chat");
  assert.equal(await page.getByTestId("user-message").count(), 0);
  await page.waitForURL(`${BASE}/assistant`);
});

// ---------- Performance (Shopify + Meta Ads) ----------
// Expected answers are worked out here from e2e/metrics-fixture.mjs, without the app's own code.

const BARE = process.env.E2E_BARE_URL;
const BROKEN = process.env.E2E_BROKEN_URL;
const SCOPE = process.env.E2E_SCOPE_URL;
const SHOPIFY_MOCK = process.env.E2E_SHOPIFY_URL;

function expected(cur, prev) {
  const days = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const shop = (ks) =>
    ks.reduce(
      (s, k) => {
        const d = fx.shopDay(k);
        s.sales += d.sales;
        s.sessions += d.sessions;
        s.converted += d.converted;
        for (const c of fx.checkoutsOn(k)) if (!c.completed) {
          s.abandoned += 1;
          s.abandonedValue += c.value;
        }
        return s;
      },
      { sales: 0, sessions: 0, converted: 0, abandoned: 0, abandonedValue: 0 },
    );
  const meta = (ks) =>
    ks.reduce(
      (s, k) => {
        const d = fx.metaDay(k);
        if (!d) return s;
        s.spend += d.spend;
        s.clicks += d.linkClicks;
        s.value += d.purchaseValue;
        s.purchases += d.purchases;
        return s;
      },
      { spend: 0, clicks: 0, value: 0, purchases: 0 },
    );
  return { shop: shop(days(...cur)), shopPrev: shop(days(...prev)), meta: meta(days(...cur)), metaPrev: meta(days(...prev)) };
}
const usd = (n, digits = 0) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
const compactUsd = (n) =>
  Math.abs(n) >= 10_000
    ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(n).replace("K", "k")
    : usd(n);
const pctChange = (a, b) => Math.abs(Math.round(((a - b) / b) * 100));

const kpi = (id) => page.getByTestId(`kpi-${id}`);
const kpiValue = async (id) => (await kpi(id).locator("[data-part=value]").innerText()).trim();
const kpiDelta = async (id) => (await kpi(id).locator("[data-part=delta]").innerText()).replace(/\s+/g, " ").trim();

/** Home screenshots at the three review widths. */
async function homeShots(name) {
  await page.waitForLoadState("networkidle");
  for (const [label, size] of [["1440", { width: 1440, height: 900 }], ["1024", { width: 1024, height: 768 }], ["390", MOBILE]]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS, `home2-${name}-${label}.png`), fullPage: true });
    const overflow = await page.evaluate(() => {
      const over = document.documentElement.scrollWidth - window.innerWidth;
      const culprits = [...document.querySelectorAll("body *")]
        .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .slice(0, 3)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`);
      return { over, culprits };
    });
    assert.ok(overflow.over <= 0, `no sideways scroll at ${label}px (${overflow.over}px over: ${overflow.culprits.join(" | ")})`);
  }
  await page.setViewportSize(DESKTOP);
}

test("performance: connected home shows the fixture's totals, deltas and top ad", async () => {
  await page.goto(`${BASE}/`);
  await page.getByTestId("performance").waitFor();
  const e = expected([1, 30], [31, 60]);

  // Shopify
  assert.equal(await kpiValue("total-sales"), compactUsd(e.shop.sales));
  assert.equal(await kpi("total-sales").locator("[data-part=value]").getAttribute("title"), usd(e.shop.sales, 2));
  assert.equal(await kpiDelta("total-sales"), `up ${pctChange(e.shop.sales, e.shopPrev.sales)}% vs prior 30d`);
  assert.equal(await kpiValue("visitors"), e.shop.sessions.toLocaleString("en-US"));
  assert.equal(await kpiDelta("visitors"), `up ${pctChange(e.shop.sessions, e.shopPrev.sessions)}% vs prior 30d`);
  const conv = e.shop.converted / e.shop.sessions;
  const convPrev = e.shopPrev.converted / e.shopPrev.sessions;
  assert.equal(await kpiValue("conversion"), `${(conv * 100).toFixed(1)}%`);
  assert.equal(await kpiDelta("conversion"), `up ${Math.abs((conv - convPrev) * 100).toFixed(1)} pts vs prior 30d`);
  assert.equal(await kpiValue("abandoned"), String(e.shop.abandoned));
  assert.equal(await kpiDelta("abandoned"), `up ${pctChange(e.shop.abandoned, e.shopPrev.abandoned)}% vs prior 30d`);
  // Abandoned carts going up is bad: problem colour. Sales going up is good: green.
  assert.match(await kpi("abandoned").locator("[data-part=delta] [data-tone=bad]").innerText(), /%/);
  assert.match(await kpi("total-sales").locator("[data-part=delta] [data-tone=good]").innerText(), /%/);

  // Meta
  assert.equal(await kpiValue("ad-spend"), compactUsd(e.meta.spend));
  // Spend is neutral: grey either way.
  assert.equal(await kpi("ad-spend").locator("[data-part=delta] [data-tone=neutral]").first().isVisible(), true);
  assert.equal(await kpi("ad-spend").locator("[data-part=delta] [data-tone=good], [data-part=delta] [data-tone=bad]").count(), 0);
  const cpc = e.meta.spend / e.meta.clicks;
  assert.equal(await kpiValue("cpc"), usd(cpc, 2));
  const roas = e.meta.value / e.meta.spend;
  assert.equal(await kpiValue("roas"), `${roas.toFixed(2)}×`);
  assert.equal(await kpiDelta("roas"), `up ${pctChange(roas, e.metaPrev.value / e.metaPrev.spend)}% vs prior 30d`);

  // The answer: Meta-attributed return per $1 against the $6 goal, and blended shown separately.
  assert.equal((await page.getByTestId("hero-roas").innerText()).trim(), usd(roas, 2));
  assert.equal((await page.getByTestId("goal-chip").innerText()).trim(), "Below goal");
  // The gauge reads from the same numbers: its value, the $6 goal and the gap to it.
  const gauge = page.getByTestId("hero-gauge");
  assert.equal(Number(await gauge.getByRole("meter").getAttribute("aria-valuenow")).toFixed(2), roas.toFixed(2));
  assert.equal(await gauge.getByRole("meter").getAttribute("aria-valuetext"), `${usd(roas, 2)} per $1, goal $6.00`);
  assert.ok((await gauge.innerText()).includes(`−${usd(6 - roas, 2)}`), "gauge shows the gap to the goal");
  const blended = e.shop.sales / e.meta.spend;
  assert.equal((await page.getByTestId("hero-blended").locator("[data-part=value]").innerText()).trim(), usd(blended, 2));
  assert.match(await page.getByTestId("hero-facts").innerText(), new RegExp(`${compactUsd(e.meta.spend).replace("$", "\\$")} spent`));

  // Top ad: tied on sales with a bigger ad, wins on ROAS; the $2 ad with the best ROAS is ignored.
  const top = page.getByTestId("top-ad");
  assert.equal((await top.getByTestId("top-ad-name").innerText()).trim(), fx.TOP_AD.name);
  const stats = (await top.getByTestId("top-ad-stats").innerText()).replace(/\s+/g, " ");
  assert.match(stats, /Spend \$250 ROAS 10\.40× CPC \$1\.25/);
  const href = await top.getByTestId("top-ad-open").getAttribute("href");
  assert.equal(href, `https://adsmanager.facebook.com/adsmanager/manage/ads?act=${fx.AD_ACCOUNT_ID}&selected_ad_ids=${fx.TOP_AD.id}`);
  assert.ok(await top.locator("img").evaluate((img) => img.complete && img.naturalWidth > 0), "preview image loads");

  // Trend chart and the updated pill.
  assert.equal(await page.getByTestId("trend").locator("table tbody tr").count(), 30);
  assert.match(await page.getByTestId("updated-pill").innerText(), /Updated \d{1,2}:\d{2}\s?[AP]M/);

  // The Dev Dashboard path was used: client credentials, then the versioned GraphQL endpoint.
  const shopReqs = await (await fetch(`${SHOPIFY_MOCK}/__requests`)).json();
  assert.ok(shopReqs.some((r) => r.path === "/admin/oauth/access_token"), "token exchange");
  assert.ok(shopReqs.some((r) => r.path === "/admin/api/2026-10/graphql.json"), "versioned GraphQL endpoint");

  // No credential ever reaches the page.
  const html = await page.content();
  for (const secret of [mockMeta.ACCESS_TOKEN, mockShopify.CLIENT_SECRET, mockShopify.CLIENT_ID]) assert.ok(!html.includes(secret), "no secrets in HTML");

  await homeShots("connected");
});

test("performance: range control, tiny bases and today", async () => {
  await page.goto(`${BASE}/`);
  await Promise.all([page.waitForURL(/\?range=7d$/), page.getByRole("link", { name: "7 days", exact: true }).click()]);
  await page.getByTestId("performance").waitFor();
  assert.equal(await page.getByTestId("range-control").locator("[aria-current=true]").innerText(), "7 days");
  const e = expected([1, 7], [8, 14]);
  assert.equal(await kpiValue("total-sales"), compactUsd(e.shop.sales));
  // A previous base under 5 reads "was 3" in grey, never a red percentage.
  assert.equal(e.shopPrev.abandoned < 5, true);
  assert.match(await kpiDelta("abandoned"), new RegExp(`^was ${e.shopPrev.abandoned}\\b`));
  assert.equal(await page.getByTestId("trend").locator("table tbody tr").count(), 7);

  await page.goto(`${BASE}/?range=today`);
  await page.getByTestId("performance").waitFor();
  const t = expected([0, 0], [1, 1]);
  assert.equal(await kpiValue("total-sales"), compactUsd(t.shop.sales));
  assert.match(await kpiDelta("total-sales"), /vs yesterday$/);
  // A running day is never coloured as good or bad.
  assert.equal(await page.getByTestId("group-shopify").locator("[data-part=delta] [data-tone=good], [data-part=delta] [data-tone=bad]").count(), 0);
  await page.screenshot({ path: path.join(SHOTS, "home2-today-1440.png"), fullPage: false });
});

test("performance: not connected shows calm notes and dashes, never $0", async () => {
  await page.goto(`${BARE}/`);
  await page.getByTestId("performance").waitFor();
  for (const id of ["total-sales", "visitors", "conversion", "abandoned", "ad-spend", "cpc", "roas"]) {
    assert.equal(await kpiValue(id), "—", `${id} shows a dash`);
  }
  assert.equal((await page.getByTestId("hero-roas").innerText()).trim(), "—");
  assert.match(await page.getByTestId("note-Shopify").innerText(), /Shopify isn't connected/);
  assert.match(await page.getByTestId("note-Meta Ads").innerText(), /Meta Ads isn't connected/);
  assert.equal(await page.getByTestId("updated-pill").count(), 0);
  const text = await page.getByTestId("performance").innerText();
  assert.doesNotMatch(text, /\$0(?![\d.,])/, "no fake $0");
  assert.equal(await page.getByTestId("note-Shopify").getByRole("link", { name: /Set up in Settings/ }).getAttribute("href"), "/settings#connections");
  // The rest of Home still works.
  assert.ok(await page.getByText("AI spend this month").isVisible());
  await homeShots("not-connected");

  await page.goto(`${BARE}/settings`);
  const conns = page.getByTestId("connections");
  assert.match(await page.getByTestId("connection-shopify").innerText(), /Not connected[\s\S]*SHOPIFY_STORE_DOMAIN[\s\S]*SHOPIFY_CLIENT_ID[\s\S]*SHOPIFY_CLIENT_SECRET/);
  assert.match(await page.getByTestId("connection-meta").innerText(), /Not connected[\s\S]*META_ACCESS_TOKEN[\s\S]*META_AD_ACCOUNT_ID/);
  assert.equal(await conns.locator("input").count(), 0, "no token inputs");
  await page.getByTestId("connections").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, "home2-settings-not-connected-1440.png"), fullPage: true });
});

test("performance: Meta failing leaves Shopify working", async () => {
  await page.goto(`${BROKEN}/`);
  await page.getByTestId("performance").waitFor();
  const e = expected([1, 30], [31, 60]);
  assert.equal(await kpiValue("total-sales"), compactUsd(e.shop.sales));
  assert.equal(await kpiValue("ad-spend"), "—");
  const note = page.getByTestId("note-Meta Ads");
  assert.equal(await note.getAttribute("role"), "alert");
  assert.match(await note.innerText(), /Couldn't load Meta Ads\. Meta rejected the access token/);
  assert.equal(await note.getByRole("link", { name: "Retry" }).getAttribute("href"), "/");
  assert.equal(await page.getByTestId("note-Shopify").count(), 0);
  assert.doesNotMatch(await page.getByTestId("performance").innerText(), /OAuthException|fbtrace|Session has expired/);
  await homeShots("error");

  await page.goto(`${BROKEN}/settings`);
  assert.match(await page.getByTestId("connection-meta").innerText(), /Error[\s\S]*Meta rejected the access token/);
  assert.match(await page.getByTestId("connection-shopify").innerText(), /Connected[\s\S]*HTG e2e store/);
});

test("performance: a refused permission is named, and sales still load", async () => {
  // This store's app lacks read_orders, so Shopify refuses abandoned checkouts.
  await page.goto(`${SCOPE}/`);
  await page.getByTestId("performance").waitFor();
  const e = expected([1, 30], [31, 60]);
  assert.equal(await kpiValue("total-sales"), compactUsd(e.shop.sales));
  assert.equal(await kpiValue("abandoned"), "—");
  assert.match(await page.getByTestId("kpi-abandoned").innerText(), /Needs the read_orders scope/);
  assert.match(
    await page.getByTestId("note-abandoned").innerText(),
    /refused abandoned checkouts\. The app doesn't have the read_orders scope\. Add the read_orders scope/,
  );
  assert.equal(await page.getByTestId("note-Shopify").count(), 0);

  await page.goto(`${SCOPE}/settings`);
  const conn = await page.getByTestId("connection-shopify").innerText();
  assert.match(conn, /Connected, missing permission[\s\S]*HTG e2e store[\s\S]*read_orders/);
  assert.doesNotMatch(conn, /Check in Vercel/);
  await page.getByTestId("connections").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, "home2-settings-missing-permission-1440.png"), fullPage: true });
});

test("settings: connections show connected without any token values", async () => {
  await page.goto(`${BASE}/settings`);
  assert.match(await page.getByTestId("connection-shopify").innerText(), /Connected[\s\S]*HTG e2e store/);
  assert.match(await page.getByTestId("connection-meta").innerText(), /Connected[\s\S]*HTG e2e ad account/);
  const html = await page.content();
  for (const secret of [mockMeta.ACCESS_TOKEN, mockShopify.CLIENT_SECRET]) assert.ok(!html.includes(secret), "no secrets in settings");
  await page.getByTestId("connections").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, "home2-settings-connected-1440.png"), fullPage: true });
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

// ---------------------------------------------------------------- calendar
const dialog = () => page.getByRole("dialog");

async function openNewEntry() {
  await page.getByRole("button", { name: "New entry" }).first().click();
  await dialog().getByLabel("Title").waitFor();
}

test("calendar: sidebar link, month grid and derived shoot entries", async () => {
  await page.goto(`${BASE}/`);
  await Promise.all([page.waitForURL(/\/calendar$/), page.locator("aside").getByRole("link", { name: "Calendar" }).click()]);
  await page.getByRole("heading", { name: "Calendar", exact: true }).waitFor();
  assert.equal(await page.locator("aside").getByRole("link", { name: "Calendar" }).getAttribute("aria-current"), "page");
  assert.equal(await page.getByTestId("month-title").innerText(), monthTitle(isoInDays(0)));
  // Sunday-first.
  const heads = await page.locator("[data-testid=month-grid] .grid-cols-7").first().innerText();
  assert.match(heads.replace(/\s+/g, " "), /^SUN MON TUE WED THU FRI SAT$/i);
  // Shoot dates from items appear on their own, linking to the item.
  await page.goto(`${BASE}/calendar?month=${monthOf(JUNIOR_SHOOT)}`);
  const shootBar = page.locator("[data-testid=month-grid] a[data-bar^='shoot:']", { hasText: "Junior Sets Commercial" });
  await shootBar.waitFor();
  assert.equal(await shootBar.getAttribute("href"), new URL(itemUrls.junior).pathname);
  await page.goto(`${BASE}/calendar?month=2027-03`);
  assert.ok(await page.locator("[data-testid=month-grid] a[data-bar^='shoot:']", { hasText: "Wedge launch hero film" }).isVisible());
  // Not stored: no calendar rows exist for the shoots.
  const state = await (await fetch(`${SUPABASE}/__state`)).json();
  assert.equal(state.calendar_entries.length, 0, "shoots are derived, not stored");
  // Shoots can be filtered on their own.
  await page.goto(`${BASE}/calendar?month=2027-03&channel=Shoot`);
  assert.equal(await page.getByRole("list", { name: "Filter by channel" }).locator('[aria-current="true"]').innerText(), "Shoots");
});

test("calendar: create, edit and delete an entry", async () => {
  const start = isoInDays(2);
  const end = isoInDays(4);
  page.on("dialog", async (d) => {
    assert.fail(`unexpected browser dialog: ${d.message()}`);
  });
  await page.goto(`${BASE}/calendar?month=${monthOf(start)}`);
  await openNewEntry();
  // Validation: empty title, then an end date before the start date.
  await dialog().getByRole("button", { name: "Add entry" }).click();
  assert.match(await dialog().getByRole("alert").first().innerText(), /Title is required/);
  await dialog().getByLabel("Title").fill("Wedge Wednesday social");
  await dialog().getByRole("button", { name: "Add entry" }).click();
  assert.match(await dialog().getByRole("alert").first().innerText(), /Choose a channel/);
  await dialog().getByLabel("Channel").selectOption("Social ads");
  await dialog().getByLabel("Start").fill(start);
  await dialog().getByLabel("End").fill(isoInDays(1));
  await dialog().getByRole("button", { name: "Add entry" }).click();
  assert.match(await dialog().getByRole("alert").first().innerText(), /End date cannot be before the start date/);
  await dialog().getByLabel("End").fill(end);
  await dialog().getByLabel("Notes").fill("Three wedge angles, vertical.");
  await dialog().getByLabel("Linked item").selectOption({ label: "Junior Sets Commercial" });
  await Promise.all([dialog().waitFor({ state: "detached" }), dialog().getByRole("button", { name: "Add entry" }).click()]);
  await toast("Entry added").waitFor();
  const bar = page.locator("[data-testid=month-grid] button[data-bar^='entry:']", { hasText: "Wedge Wednesday social" });
  await bar.first().waitFor();
  let rows = (await (await fetch(`${SUPABASE}/__state`)).json()).calendar_entries;
  assert.equal(rows.length, 1);
  assert.deepEqual(
    [rows[0].channel, rows[0].start_date, rows[0].end_date, rows[0].status],
    ["Social ads", start, end, "Planned"],
  );
  assert.ok(rows[0].item_id, "linked item saved");

  // Edit: reopens with saved values.
  await bar.first().click();
  assert.equal(await dialog().getByLabel("Title").inputValue(), "Wedge Wednesday social");
  assert.equal(await dialog().getByLabel("Notes").inputValue(), "Three wedge angles, vertical.");
  await dialog().getByLabel("Title").fill("Wedge Wednesday social v2");
  await dialog().getByLabel("Status").selectOption("Live");
  await Promise.all([dialog().waitFor({ state: "detached" }), dialog().getByRole("button", { name: "Save changes" }).click()]);
  await toast("Entry updated").waitFor();
  await page.locator("[data-testid=month-grid] button[data-bar^='entry:']", { hasText: "Wedge Wednesday social v2" }).first().waitFor();
  rows = (await (await fetch(`${SUPABASE}/__state`)).json()).calendar_entries;
  assert.deepEqual([rows[0].title, rows[0].status], ["Wedge Wednesday social v2", "Live"]);

  // Delete needs an in-page confirmation (never window.confirm); backing out keeps the entry.
  await page.locator("[data-testid=month-grid] button[data-bar^='entry:']").first().click();
  await dialog().getByRole("button", { name: "Delete" }).click();
  const confirm = dialog().getByRole("alertdialog");
  assert.match(await confirm.innerText(), /Delete Wedge Wednesday social v2\?/);
  await confirm.getByRole("button", { name: "Keep entry" }).click();
  assert.equal((await (await fetch(`${SUPABASE}/__state`)).json()).calendar_entries.length, 1);
  await dialog().getByRole("button", { name: "Delete" }).click();
  await Promise.all([dialog().waitFor({ state: "detached" }), dialog().getByRole("button", { name: "Yes, delete" }).click()]);
  await toast("Entry deleted").waitFor();
  assert.equal(await page.locator("[data-testid=month-grid] button[data-bar^='entry:']").count(), 0);
  assert.equal((await (await fetch(`${SUPABASE}/__state`)).json()).calendar_entries.length, 0);
  page.removeAllListeners("dialog");
});

test("calendar: month navigation is linkable", async () => {
  await page.goto(`${BASE}/calendar?month=2026-12`);
  assert.equal(await page.getByTestId("month-title").innerText(), "December 2026");
  await Promise.all([page.waitForURL(/month=2027-01/), page.getByRole("link", { name: "Next month" }).click()]);
  assert.equal(await page.getByTestId("month-title").innerText(), "January 2027");
  await Promise.all([page.waitForURL(/month=2026-12/), page.getByRole("link", { name: "Previous month" }).click()]);
  await Promise.all([page.waitForURL(/month=2026-11/), page.getByRole("link", { name: "Previous month" }).click()]);
  assert.equal(await page.getByTestId("month-title").innerText(), "November 2026");
  // Leap-year February has 29 days in the grid.
  await page.goto(`${BASE}/calendar?month=2028-02`);
  assert.ok(await page.locator('[data-testid=month-grid] [data-day="2028-02-29"]').count());
  assert.equal(await page.locator('[data-testid=month-grid] [data-day="2028-03-01"]').count(), 1, "trailing days of next month");
  // Today returns to the current month; a bad value falls back to it.
  await Promise.all([page.waitForURL(`${BASE}/calendar`), page.getByRole("link", { name: "Today", exact: true }).click()]);
  assert.equal(await page.getByTestId("month-title").innerText(), monthTitle(isoInDays(0)));
  await page.goto(`${BASE}/calendar?month=banana`);
  assert.equal(await page.getByTestId("month-title").innerText(), monthTitle(isoInDays(0)));
  // Channel filter keeps the month (one that isn't the current month, which the links leave out).
  const other = isoInDays(0).slice(0, 7) === "2027-03" ? "2027-04" : "2027-03";
  await page.goto(`${BASE}/calendar?month=${other}`);
  await Promise.all([
    page.waitForURL(new RegExp(`month=${other}&channel=Email`)),
    page.getByRole("list", { name: "Filter by channel" }).getByRole("link", { name: "Email" }).click(),
  ]);
});

test("calendar: seeded month, up next on home, screenshots", async () => {
  const seed = (title, channel, from, to, status = "Planned") => ({
    title,
    channel,
    start_date: isoInDays(from),
    end_date: to === undefined ? null : isoInDays(to),
    status,
    notes: null,
  });
  await fetch(`${SUPABASE}/__seed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      table: "calendar_entries",
      rows: [
        seed("Fall TV flight", "TV ads", -6, -3, "Done"),
        seed("Holiday email series", "Email", 1, 6),
        seed("Google search always-on", "Google and search ads", 2, 20, "Live"),
        seed("Wedge social burst", "Social ads", 5),
        seed("Organic reels: Harry's tips", "Organic social", 5),
        seed("Junior Sets TV flight", "TV ads", 8, 10),
        seed("Gift guide promotion", "Other promotion", 14, 16),
      ],
    }),
  });
  const viewMonth = monthOf(isoInDays(7));
  await page.goto(`${BASE}/calendar?month=${viewMonth}`);
  await page.getByText("Holiday email series").first().waitFor();
  assert.ok(await page.getByRole("list", { name: "Filter by channel" }).getByRole("link", { name: "Social ads" }).isVisible(), "legend");
  // Channel filter narrows the grid.
  await page.goto(`${BASE}/calendar?month=${viewMonth}&channel=Email`);
  await page.getByText("Holiday email series").first().waitFor();
  assert.equal(await page.locator("[data-testid=month-grid] [data-bar]").filter({ hasText: "Google search" }).count(), 0);
  await page.goto(`${BASE}/calendar?month=${viewMonth}`);
  await shot("calendar", { fullPage: true });
  // Phones: agenda grouped by day, no sideways scroll, grid hidden.
  await page.setViewportSize(MOBILE);
  assert.ok(await page.getByTestId("agenda").isVisible());
  assert.ok(!(await page.getByTestId("month-grid").isVisible()));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "calendar fits 390px");
  assert.ok((await page.locator("[data-agenda-day]").count()) >= 3);
  await page.setViewportSize(DESKTOP);
  // Entry dialog screenshot (edit state), desktop and phone.
  await page.getByTestId("month-grid").locator("button[data-bar^='entry:']", { hasText: "Holiday email series" }).first().click();
  await dialog().getByLabel("Title").waitFor();
  await shot("calendar-entry-dialog", { fullPage: false });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "dialog fits");
  await page.keyboard.press("Escape");
  await dialog().waitFor({ state: "detached" });

  // Home: "Up next" lists the next 5 dated things across channels.
  await page.goto(`${BASE}/`);
  const upNext = page.getByTestId("up-next");
  await upNext.waitFor();
  assert.equal(await upNext.locator("ol > li").count(), 5);
  assert.match(await upNext.locator("ol > li").first().innerText(), /Holiday email series/);
  assert.match(await upNext.innerText(), /Google search always-on/);
  assert.doesNotMatch(await upNext.innerText(), /Fall TV flight/, "past entries are not listed");
  await shot("home");
});

test("calendar: a missing table shows a calm notice and the rest of the app keeps working", async () => {
  const set = (missing) => fetch(`${SUPABASE}/__table?name=calendar_entries&missing=${missing}`, { method: "POST" });
  await set(1);
  try {
    await page.goto(`${BASE}/calendar`);
    const notice = page.getByTestId("calendar-missing");
    await notice.waitFor();
    assert.equal((await notice.innerText()).trim(), "Calendar isn't set up yet. Run migration 0002 in Supabase.");
    assert.equal(await page.getByRole("button", { name: "New entry" }).count(), 0);
    await shot("calendar-not-set-up");
    await page.goto(`${BASE}/`);
    const upNext = page.getByTestId("up-next");
    await upNext.waitFor();
    assert.match(await upNext.innerText(), /Calendar isn't set up yet\. Run migration 0002 in Supabase\./);
    // Everything else on home still renders, and items still load.
    assert.ok(await page.getByText("AI spend this month").isVisible());
    assert.ok(await page.locator("section[aria-labelledby=next-h]").getByRole("link", { name: "Junior Sets Commercial" }).isVisible());
    await page.goto(`${BASE}/items`);
    await page.getByText("Wedge launch hero film").waitFor();
  } finally {
    await set(0);
  }
  await page.goto(`${BASE}/calendar`);
  await page.getByTestId("month-title").waitFor();
});

test("item page: section nav order matches the page and links land on the sections", async () => {
  await page.goto(itemUrls.hero);
  const navLabels = await page.getByRole("navigation", { name: "Sections" }).getByRole("link").allInnerTexts();
  const order = await page.evaluate(() =>
    [...document.querySelectorAll("section[data-section]")].map((s) => s.querySelector("h2").textContent),
  );
  assert.deepEqual(navLabels, order, "nav order equals on-page order");
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Brand check" }).click();
  await page.waitForTimeout(300);
  const top = await page.evaluate(() => document.getElementById("brand-check").getBoundingClientRect().top);
  assert.ok(top >= 0 && top < 900, `Brand check scrolled into view (top ${top})`);
  assert.equal(await page.getByRole("navigation", { name: "Sections" }).locator('[aria-current="location"]').innerText(), "Brand check");
});

test("toasts sit clear of the tab bar and dismiss themselves", async () => {
  await page.setViewportSize(MOBILE);
  await page.goto(itemUrls.uni);
  await page.locator('select[aria-label="Status"]').selectOption("Editing");
  const t = page.locator("[data-toast]").first();
  await t.waitFor();
  const [toastBox, tabBox] = await Promise.all([t.boundingBox(), page.locator("nav[aria-label=Main]").last().boundingBox()]);
  assert.ok(toastBox.y + toastBox.height <= tabBox.y, "toast does not overlap the tab bar");
  await t.waitFor({ state: "detached", timeout: 8000 });
  await page.setViewportSize(DESKTOP);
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
  assert.equal(reqs.length, 3, "clarifying check + creative director + brand guardian");
  const props = (r) => r.body.output_config?.format?.schema?.properties ?? {};
  const [check, cd, bg] = reqs;
  assert.ok("ready" in props(check), "the clarifying check runs first");
  assert.equal(check.body.model, "claude-haiku-5-5", "the check uses the cheapest model");
  assert.ok("concept" in props(cd));
  assert.equal(cd.body.model, "claude-sonnet-5-5");
  assert.ok("verdict" in props(bg));
  assert.equal(bg.body.model, "claude-haiku-5-5");
  assert.ok(cd.body.system[0].cache_control, "system prompt is cache-marked");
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

test("a Claude API error shows a plain message, never raw JSON", async () => {
  await fetch(`${CLAUDE}/__reset`);
  const apiMessage =
    "This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use.";
  await fetch(`${CLAUDE}/__fail?status=400&type=invalid_request_error&message=${encodeURIComponent(apiMessage)}`);
  try {
    await page.goto(itemUrls.gloves);
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    const alert = page.locator("p[role=alert]");
    await alert.waitFor();
    assert.match(await alert.innerText(), /Your Claude API key isn't tied to a workspace/);
    await toast("Your Claude API key isn't tied to a workspace").waitFor();
    const text = await page.locator("body").innerText();
    assert.doesNotMatch(text, /invalid_request_error|"type"|anthropic-workspace-id header/);
    const reqs = await claudeRequests();
    assert.ok(reqs.length >= 1, "the app called the API");
    assert.ok(reqs.every((r) => r.headers["anthropic-workspace-id"] === "wrkspc_e2e_placeholder"), "workspace header sent");
    await shot("items-detail-ai-error", { fullPage: false, prepare: () => page.evaluate(() => window.scrollTo(0, 0)) });
  } finally {
    await fetch(`${CLAUDE}/__reset`);
  }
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
  // Desktop: the icon rail's Sign out button (its tooltip is its name).
  await Promise.all([page.waitForURL(`${BASE}/login`), page.getByRole("button", { name: "Sign out" }).click()]);
  await page.goto(`${BASE}/items`);
  assert.equal(new URL(page.url()).pathname, "/login");
});
