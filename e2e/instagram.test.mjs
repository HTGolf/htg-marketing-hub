// End-to-end tests for Instagram posts: composer, crop, exact previews, publish now, scheduling, the calendar and
// the cron. Meta's Graph API is e2e/mock-meta.mjs (it downloads each image_url and refuses anything that is not a
// JPEG inside 4:5 to 1.91:1, like Instagram); Supabase and its storage are e2e/mock-supabase.mjs.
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
const BARE = process.env.E2E_BARE_URL;
const BROKEN = process.env.E2E_BROKEN_URL;
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const SUPABASE = process.env.E2E_SUPABASE_URL;
const META = process.env.E2E_META_URL;
const CRON_SECRET = process.env.E2E_CRON_SECRET;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "instagram");
for (const [k, v] of Object.entries({ BASE, BARE, BROKEN, EMAIL, PASSWORD, SUPABASE, META, CRON_SECRET })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });
const FILES = path.join(SHOTS, "..", "instagram-files");
fs.mkdirSync(FILES, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const json = { "Content-Type": "application/json" };

let browser, context, page;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const igState = async () => (await fetch(`${META}/__ig`)).json();
const igSet = (body) => fetch(`${META}/__ig`, { method: "POST", headers: json, body: JSON.stringify(body) });
const metaRequests = async () => (await fetch(`${META}/__requests`)).json();
const patch = (table, match, set) => fetch(`${SUPABASE}/__patch`, { method: "POST", headers: json, body: JSON.stringify({ table, match, set }) });
const tableMissing = (name, missing) => fetch(`${SUPABASE}/__table?name=${name}&missing=${missing ? 1 : 0}`, { method: "POST" });
const cron = (url, auth) => fetch(`${url}/api/cron/instagram`, { headers: auth ? { Authorization: auth } : {}, redirect: "manual" });
const postRow = async (id) => (await state()).instagram_posts.find((p) => p.id === id);
const postId = () => new URL(page.url()).pathname.split("/").pop();

/** instagram/<name>-1440.png and -390.png at device scale 2; the page must not scroll sideways at either width. */
async function shots(name, { fullPage = true, target = page } = {}) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(300);
    await target.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`), ...(target === page ? { fullPage } : {}) });
    const wide = await page.evaluate(() =>
      document.documentElement.scrollWidth <= window.innerWidth
        ? []
        : [...document.querySelectorAll("body *")]
            .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1)
            .slice(0, 6)
            .map((e) => `${e.tagName}.${String(e.className).slice(0, 80)} [${e.getAttribute("data-testid") ?? ""}] ${Math.round(e.getBoundingClientRect().right)}`),
    );
    assert.deepEqual(wide, [], `${name} fits ${size.width}px`);
  }
  await page.setViewportSize(DESKTOP);
}

async function signIn(p, base) {
  await p.goto(`${base}/login`);
  await p.fill("#email", EMAIL);
  await p.fill("#password", PASSWORD);
  await Promise.all([p.waitForURL(`${base}/`), p.click("button:text('Sign in')")]);
}

/** A test photo: a gradient with a ball and a label, so crops are visible in screenshots. */
async function photo(name, width, height, hue, format = "jpeg") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,38%)"/><stop offset="1" stop-color="hsl(${hue + 40},55%,18%)"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${width * 0.5}" cy="${height * 0.55}" r="${Math.min(width, height) * 0.18}" fill="#f4f1ea"/>
    <text x="${width * 0.06}" y="${height * 0.12}" font-family="sans-serif" font-size="${Math.round(height * 0.07)}" fill="#ffffff">${name}</text>
    <text x="${width * 0.94}" y="${height * 0.94}" text-anchor="end" font-family="sans-serif" font-size="${Math.round(height * 0.05)}" fill="#ffffff">edge</text></svg>`;
  const img = sharp(Buffer.from(svg));
  const file = path.join(FILES, `${name}.${format === "jpeg" ? "jpg" : format}`);
  fs.writeFileSync(file, await (format === "png" ? img.png() : img.jpeg({ quality: 88 })).toBuffer());
  return file;
}

const files = {};
before(async () => {
  files.wedge = await photo("Wedge", 1600, 1000, 140);
  files.junior = await photo("Junior", 1000, 1600, 340, "png");
  files.glove = await photo("Glove", 1200, 1200, 210);
  files.tiny = await photo("Tiny", 200, 200, 30);
  await igSet({ reset: true });
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 2 });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => assert.fail(`unexpected browser dialog: ${d.message()}`));
  await signIn(page, BASE);
});
// Files run in name order: leave the mocks as fresh as this file found them (no posts, items or stored files).
after(async () => {
  await igSet({ reset: true });
  await fetch(`${SUPABASE}/__reset`, { method: "POST" });
  await browser?.close();
});

async function newPost() {
  await page.goto(`${BASE}/instagram`);
  await Promise.all([page.waitForURL(/\/instagram\/[0-9a-f-]{36}$/), page.getByTestId("ig-new").click()]);
  await page.getByTestId("composer").waitFor();
  return postId();
}
async function upload(...paths) {
  const before = await page.getByTestId("ig-media").count();
  await page.getByTestId("ig-upload").setInputFiles(paths);
  await page.waitForFunction((n) => document.querySelectorAll("[data-testid=ig-media]").length === n, before + paths.length);
}
const box = async (testId, root = page) => root.getByTestId(testId).first().boundingBox();
const ratioOf = (b) => b.width / b.height;

test("instagram: calm not-set-up state when migration 0008 has not run", async () => {
  await tableMissing("instagram_posts", true);
  try {
    await page.goto(`${BASE}/instagram`);
    assert.match(await page.getByTestId("ig-setup").innerText(), /Run migration 0008/);
    assert.equal(await page.getByTestId("ig-new").count(), 0);
    const api = await page.request.post(`${BASE}/api/instagram/posts`, { data: {} });
    assert.equal(api.status(), 503);
    assert.equal((await api.json()).code, "setup");
    // The calendar still works without the table.
    await page.goto(`${BASE}/calendar`);
    await page.getByTestId("month-title").waitFor();
  } finally {
    await tableMissing("instagram_posts", false);
  }
});

test("instagram: compose a feed photo, crop it, see the exact previews, publish now once", async () => {
  await page.goto(`${BASE}/`);
  await Promise.all([page.waitForURL(/\/instagram$/), page.locator("aside").getByRole("link", { name: "Instagram" }).click()]);
  assert.match(await page.getByTestId("ig-connected").innerText(), /Connected to @htg_e2e · 3 of 50 API posts used in the last 24 hours/);
  assert.match(await page.getByTestId("ig-cadence").innerText(), /next daily check after their time \(next: .+ (PST|PDT), give or take an hour\)/);

  const id = await newPost();
  assert.equal((await postRow(id)).status, "draft");
  // Too small for Instagram: refused by content, and deleted again.
  await page.getByTestId("ig-upload").setInputFiles(files.tiny);
  await page.getByTestId("composer-error").getByText(/too small for Instagram/).waitFor();
  await upload(files.wedge);

  // Default ratio 4:5; the preview box and the crop box both have it.
  const media = await box("preview-media");
  assert.ok(Math.abs(ratioOf(media) - 0.8) < 0.01, `feed preview is 4:5 (${ratioOf(media)})`);
  const crop = await box("crop-box");
  assert.ok(Math.abs(ratioOf(crop) - 0.8) < 0.02, `crop box is 4:5 (${ratioOf(crop)})`);

  // Square, then drag the crop box to the right edge.
  await page.getByTestId("ratio-1:1").click();
  assert.ok(Math.abs(ratioOf(await box("preview-media")) - 1) < 0.01, "feed preview is square");
  await page.getByTestId("crop-box").scrollIntoViewIfNeeded();
  const sq = await box("crop-box");
  await page.mouse.move(sq.x + sq.width / 2, sq.y + sq.height / 2);
  await page.mouse.down();
  await page.mouse.move(sq.x + sq.width / 2 + 400, sq.y + sq.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.getByTestId("unsaved").waitFor();
  // Grid tile is 3:4 and the note says how much the square loses.
  assert.ok(Math.abs(ratioOf(await box("grid-tile")) - 0.75) < 0.02, "grid tiles are 3:4");
  assert.match(await page.getByTestId("grid-note").innerText(), /hiding about 25% of its width/);

  const caption =
    "Spin you can trust from 100 yards in. The new HTG wedges are built for players who want the ball to stop where it lands, every single time.\n\nShop the range today #golf #wedges #htgolf with @harrytaylorgolf";
  await page.getByTestId("ig-caption").fill(caption);
  assert.match(await page.getByTestId("caption-count").innerText(), new RegExp(`${[...caption].length} / 2,200 characters`));
  assert.match(await page.getByTestId("hashtag-count").innerText(), /3 \/ 30 hashtags/);
  const previewCaption = page.getByTestId("feed-preview").getByTestId("preview-caption");
  assert.equal(await previewCaption.getAttribute("data-truncated"), "true");
  const shown = await previewCaption.innerText();
  assert.ok(shown.startsWith("htg_e2e Spin you can trust"), "username first, like the feed");
  assert.ok(!shown.includes("#golf") && /… more$/.test(shown.trim()), `truncated with more: ${shown}`);
  await shots("composer", { fullPage: true });
  await page.getByTestId("feed-preview").getByTestId("preview-more").click();
  assert.ok((await previewCaption.innerText()).includes("#htgolf"), "more expands the caption");

  await page.getByTestId("ig-save").click();
  await page.getByTestId("unsaved").waitFor({ state: "detached" });
  const saved = await postRow(id);
  assert.equal(saved.crop_ratio, "1:1");
  assert.equal(saved.caption, caption);
  const m = (await state()).instagram_post_media.find((r) => r.post_id === id);
  assert.ok(m.crop.x + m.crop.w > 0.99, `crop saved at the right edge (${JSON.stringify(m.crop)})`);
  assert.equal(m.width, 1600);

  // Publish now: the dialog shows the rendered JPEGs, and nothing has gone to Meta yet.
  const before = (await metaRequests()).length;
  await page.getByTestId("ig-publish").click();
  const dialog = page.getByTestId("publish-dialog");
  await dialog.getByTestId("dialog-feed-preview").locator("img[alt^='Photo 1']").waitFor();
  assert.match(await dialog.innerText(), /posts publicly to @htg_e2e straight away\. It can't be undone from the hub/);
  assert.equal((await metaRequests()).slice(before).filter((r) => r.method === "POST").length, 0, "nothing sent before confirming");
  await shots("publish-confirm", { fullPage: false });
  await dialog.getByTestId("confirm-publish").click();
  await page.getByTestId("published-note").waitFor({ timeout: 30000 });
  assert.match(await page.getByTestId("published-note").innerText(), /Open on Instagram/);

  const ig = await igState();
  assert.equal(ig.published.length, 1);
  assert.deepEqual(ig.published[0].images, [{ width: 1080, height: 1080 }], "a 1080 px square JPEG");
  assert.equal(ig.published[0].caption, caption);
  assert.ok(ig.fetches.every((f) => f.jpeg), "Instagram only ever got JPEGs");
  const calls = (await metaRequests()).slice(before).map((r) => `${r.method} ${r.path.replace(/^\/v[\d.]+\//, "")}`);
  const limitAt = calls.indexOf("GET 17841400000000001/content_publishing_limit");
  const createAt = calls.indexOf("POST 17841400000000001/media");
  assert.ok(limitAt >= 0 && limitAt < createAt, `limit checked before upload: ${calls.join(", ")}`);
  const row = await postRow(id);
  assert.equal(row.status, "published");
  assert.equal(row.published_via, "manual");
  assert.ok(row.permalink.startsWith("https://www.instagram.com/p/"));
  assert.ok(row.publish_requested_at);

  // Never twice: the composer is read-only, and the API refuses.
  assert.equal(await page.getByTestId("ig-publish").count(), 0);
  const again = await page.request.post(`${BASE}/api/instagram/posts/${id}/publish`, { data: { hash: row.approved_hash ?? "0".repeat(64) } });
  assert.equal(again.status(), 409);
  assert.equal((await igState()).published.length, 1);
});

test("instagram: a double publish click posts once; the limit and a refused permission post nothing", async () => {
  const id = await newPost();
  await upload(files.glove);
  const prep = await (await page.request.post(`${BASE}/api/instagram/posts/${id}/prepare`)).json();
  assert.match(prep.hash, /^[0-9a-f]{64}$/);
  const before = (await igState()).published.length;
  const [a, b] = await Promise.all([
    page.request.post(`${BASE}/api/instagram/posts/${id}/publish`, { data: { hash: prep.hash } }),
    page.request.post(`${BASE}/api/instagram/posts/${id}/publish`, { data: { hash: prep.hash } }),
  ]);
  assert.deepEqual([a.status(), b.status()].sort(), [200, 409]);
  assert.equal((await igState()).published.length, before + 1, "exactly one post");

  // A stale hash (the post changed after the preview) posts nothing.
  const id2 = await newPost();
  await upload(files.glove);
  const stale = await page.request.post(`${BASE}/api/instagram/posts/${id2}/publish`, { data: { hash: "a".repeat(64) } });
  assert.equal(stale.status(), 502);
  assert.match((await stale.json()).error, /changed after it was approved.*Nothing was posted/);

  // Daily limit used up.
  await patch("instagram_posts", { id: id2 }, { status: "draft", error: null });
  await igSet({ quotaUsage: 50 });
  const prep2 = await (await page.request.post(`${BASE}/api/instagram/posts/${id2}/prepare`)).json();
  const full = await page.request.post(`${BASE}/api/instagram/posts/${id2}/publish`, { data: { hash: prep2.hash } });
  assert.match((await full.json()).error, /publishing limit is used up \(50 of 50 posts in 24 hours\)\. Nothing was posted\./);

  // The token can't publish.
  await patch("instagram_posts", { id: id2 }, { status: "draft", error: null });
  await igSet({ quotaUsage: 3, deny: true });
  const denied = await page.request.post(`${BASE}/api/instagram/posts/${id2}/publish`, { data: { hash: prep2.hash } });
  assert.match((await denied.json()).error, /isn't allowed to publish to Instagram.*instagram_content_publish/);
  await igSet({ deny: false });
  await page.goto(`${BASE}/instagram/${id2}`);
  assert.match(await page.getByTestId("failed-note").innerText(), /Nothing was posted/);
  assert.equal((await igState()).published.length, before + 1);
});

test("instagram: carousel from uploads and an item's references, scheduled, on the calendar, edits unschedule", async () => {
  // An item with a reference photo, uploaded the way References does it.
  await page.goto(`${BASE}/items/new`);
  await page.fill("#title", "Junior wedge launch");
  await page.selectOption("#category", "Social ad");
  await page.selectOption("#product_line", "Junior Sets");
  await page.fill("#idea", "Launch post for the junior wedge.");
  await Promise.all([page.waitForURL(/\/items\/[0-9a-f-]{36}$/), page.click("text=Create item")]);
  const itemId = new URL(page.url()).pathname.split("/").pop();
  const up = await (await page.request.post(`${BASE}/api/items/${itemId}/photos/upload-url`, { data: { files: [{ name: "ref.jpg", type: "image/jpeg", size: fs.statSync(files.glove).size }] } })).json();
  const put = await fetch(`${SUPABASE}/storage/v1/object/upload/sign/item-photos/${up.uploads[0].path}?token=${up.uploads[0].token}`, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: fs.readFileSync(files.glove),
  });
  assert.equal(put.status, 200);
  assert.equal((await page.request.post(`${BASE}/api/items/${itemId}/photos`, { data: { path: up.uploads[0].path, caption: "Glove on the green" } })).status(), 200);

  const id = await newPost();
  await upload(files.wedge, files.junior);
  // A second photo makes it a carousel.
  assert.equal(await page.getByTestId("format-carousel").getAttribute("aria-checked"), "true");
  await page.getByTestId("ig-item").selectOption(itemId);
  await page.getByTestId("ig-caption").fill("Junior wedges are here. Swipe for the details. #juniorgolf");
  await page.getByTestId("ig-save").click();
  await page.getByTestId("unsaved").waitFor({ state: "detached" });
  await page.getByTestId("ig-refs-open").click();
  await page.getByTestId("ig-ref").first().click();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ig-media]").length === 3);
  const mediaRows = (await state()).instagram_post_media.filter((r) => r.post_id === id);
  assert.deepEqual(mediaRows.map((r) => r.source).sort(), ["item_photo", "upload", "upload"]);

  const feed = page.getByTestId("feed-preview");
  assert.equal(await feed.getByTestId("preview-dots").locator("span").count(), 3);
  assert.equal(await feed.getByTestId("preview-counter").innerText(), "1/3");
  await feed.getByTestId("preview-next").click();
  assert.equal(await feed.getByTestId("preview-counter").innerText(), "2/3");

  // Schedule for tomorrow 9:30 in Los Angeles.
  await page.getByTestId("ig-schedule").click();
  const dialog = page.getByTestId("schedule-dialog");
  await dialog.getByTestId("dialog-feed-preview").locator("img").first().waitFor();
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(Date.now() + 86_400_000);
  await dialog.getByTestId("schedule-date").fill(tomorrow);
  await dialog.getByTestId("schedule-time").fill("09:30");
  assert.match(await dialog.getByTestId("goes-out-note").innerText(), /Goes out at the next daily check after that: .+ (8|9):00 AM (PST|PDT) \(it can run up to (9|10):00 AM\)\./);
  await shots("schedule-dialog", { fullPage: false });
  await dialog.getByTestId("confirm-schedule").click();
  await page.getByTestId("scheduled-note").waitFor();
  let row = await postRow(id);
  assert.equal(row.status, "scheduled");
  assert.equal(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }).format(new Date(row.scheduled_at)), "9:30 AM");
  const users = (await state()).instagram_posts;
  assert.ok(row.scheduled_by && row.scheduled_by === users.find((p) => p.id === id).created_by, "scheduled_by is the signed-in user");
  assert.match(row.approved_hash, /^[0-9a-f]{64}$/);
  assert.match(await page.getByTestId("scheduled-note").innerText(), /approved by e2e-/);

  // On the calendar, on its Los Angeles date.
  await page.goto(`${BASE}/calendar?month=${tomorrow.slice(0, 7)}`);
  const bar = page.locator(`[data-bar="instagram:${id}"]`);
  await bar.waitFor();
  assert.match(await bar.getAttribute("aria-label"), /^Instagram: Junior wedges are here\..*Organic social.*Planned/);
  await page.setViewportSize(DESKTOP);
  await page.screenshot({ path: path.join(SHOTS, "calendar-1440.png"), fullPage: true });
  await page.setViewportSize(MOBILE);
  await page.waitForTimeout(300);
  await page.locator(`[data-agenda-item="instagram:${id}"]`).waitFor();
  await page.screenshot({ path: path.join(SHOTS, "calendar-390.png"), fullPage: true });
  await page.setViewportSize(DESKTOP);

  // The list groups it under Scheduled.
  await page.goto(`${BASE}/instagram`);
  assert.equal(await page.getByTestId("ig-group-scheduled").getByTestId("ig-post-card").count(), 1);
  assert.equal(await page.getByTestId("ig-group-published").getByTestId("ig-post-card").count(), 2);
  assert.ok((await page.getByTestId("ig-group-failed").getByTestId("ig-post-card").count()) >= 1);
  await shots("list");

  // Changing the caption of a scheduled post makes it a draft again.
  await page.goto(`${BASE}/instagram/${id}`);
  await page.getByTestId("ig-caption").fill("Junior wedges are here. #juniorgolf");
  await page.getByTestId("ig-save").click();
  await page.locator("[data-toast]", { hasText: "draft again" }).waitFor();
  row = await postRow(id);
  assert.equal(row.status, "draft");
  assert.equal(row.approved_hash, null);
  // Schedule again (same slot) for the cron test below.
  await page.getByTestId("ig-schedule").click();
  await page.getByTestId("schedule-dialog").getByTestId("schedule-date").fill(tomorrow);
  await page.getByTestId("schedule-dialog").getByTestId("schedule-time").fill("09:30");
  await page.getByTestId("schedule-dialog").getByTestId("confirm-schedule").click();
  await page.getByTestId("scheduled-note").waitFor();
  assert.equal((await postRow(id)).status, "scheduled");
});

test("instagram: the cron needs the secret, publishes due posts once, records failures and never retries them", async () => {
  assert.equal((await cron(BASE)).status, 401);
  assert.equal((await cron(BASE, "Bearer wrong")).status, 401);
  assert.equal((await cron(BARE, `Bearer ${CRON_SECRET}`)).status, 401, "a server without the secret refuses everything");

  const scheduled = (await state()).instagram_posts.find((p) => p.status === "scheduled");
  assert.ok(scheduled, "the scheduled carousel from the previous test");
  const notYet = await (await cron(BASE, `Bearer ${CRON_SECRET}`)).json();
  assert.equal(notYet.due, 0, "tomorrow's post isn't due");

  // Due now: two ticks at once publish it exactly once.
  await patch("instagram_posts", { id: scheduled.id }, { scheduled_at: new Date(Date.now() - 60_000).toISOString() });
  const before = (await igState()).published.length;
  const [t1, t2] = await Promise.all([cron(BASE, `Bearer ${CRON_SECRET}`), cron(BASE, `Bearer ${CRON_SECRET}`)]);
  const results = [await t1.json(), await t2.json()];
  assert.equal(results.reduce((n, r) => n + r.published, 0), 1, JSON.stringify(results));
  const ig = await igState();
  assert.equal(ig.published.length, before + 1);
  const last = ig.published.at(-1);
  assert.equal(last.carousel, true);
  assert.deepEqual(last.images, [{ width: 1080, height: 1350 }, { width: 1080, height: 1350 }, { width: 1080, height: 1350 }], "every carousel image 4:5");
  const row = await postRow(scheduled.id);
  assert.equal(row.status, "published");
  assert.equal(row.published_via, "schedule");
  assert.equal(row.published_by, scheduled.scheduled_by, "credited to whoever approved the schedule");
  const third = await (await cron(BASE, `Bearer ${CRON_SECRET}`)).json();
  assert.equal(third.due, 0);

  // A publish error is recorded on the row and never retried.
  const id = await newPost();
  await upload(files.glove);
  const prep = await (await page.request.post(`${BASE}/api/instagram/posts/${id}/prepare`)).json();
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(Date.now() + 86_400_000);
  assert.equal((await page.request.post(`${BASE}/api/instagram/posts/${id}/schedule`, { data: { date: tomorrow, time: "10:00", hash: prep.hash } })).status(), 200);
  await patch("instagram_posts", { id }, { scheduled_at: new Date(Date.now() - 60_000).toISOString() });
  await igSet({ publishError: true });
  const failed = await (await cron(BASE, `Bearer ${CRON_SECRET}`)).json();
  assert.equal(failed.failed, 1);
  const fRow = await postRow(id);
  assert.equal(fRow.status, "failed");
  assert.match(fRow.error, /Instagram had a problem creating the post\. Try again\. Nothing was posted\./);
  await igSet({ publishError: false });
  const retry = await (await cron(BASE, `Bearer ${CRON_SECRET}`)).json();
  assert.equal(retry.due, 0, "failed posts are never picked up again");
  assert.equal((await postRow(id)).status, "failed");
  const serviceLog = await (await fetch(`${SUPABASE}/__service-log`)).json();
  assert.ok(serviceLog.some((l) => l.service && l.table === "instagram_posts"), "the cron used the service role");
});

test("instagram: drafting and previews work without a connection, with the reason shown", async () => {
  // Cookies are per host, not per port: this context is already signed in on the bare server too.
  const bare = await context.newPage();
  await bare.goto(`${BARE}/instagram`);
  assert.match(await bare.getByTestId("ig-not-connected").innerText(), /META_ACCESS_TOKEN isn't set/);
  assert.match(await bare.getByTestId("ig-schedule-off").innerText(), /SUPABASE_SERVICE_ROLE_KEY and CRON_SECRET aren't set/);
  await Promise.all([bare.waitForURL(/\/instagram\/[0-9a-f-]{36}$/), bare.getByTestId("ig-new").click()]);
  await bare.getByTestId("ig-upload").setInputFiles(files.junior);
  await bare.waitForFunction(() => document.querySelectorAll("[data-testid=ig-media]").length === 1);
  await bare.getByTestId("ig-caption").fill("Draft without a connection");
  assert.equal(await bare.getByTestId("preview-username").first().innerText(), "your_account");
  assert.ok(await bare.getByTestId("ig-publish").isDisabled());
  assert.ok(await bare.getByTestId("ig-schedule").isDisabled());
  assert.match(await bare.getByTestId("send-blocker").innerText(), /Instagram isn't connected/);
  await bare.getByTestId("ig-save").click();
  await bare.getByTestId("unsaved").waitFor({ state: "detached" });
  await bare.close();

  const broken = await context.newPage();
  await broken.goto(`${BROKEN}/instagram`);
  assert.match(await broken.getByTestId("ig-not-connected").innerText(), /Meta rejected the access token/);
  await broken.close();
});
