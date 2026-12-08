// End-to-end tests for "Build with AI" in the Instagram composer: upload photos or choose saved ones (item reference
// photos, other posts' photos), send them to Claude (e2e/mock-claude.mjs answers from the photo count and the note),
// review the proposal and apply it: caption, slide order, crop shape and framing, photos left out.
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
const CLAUDE = process.env.E2E_CLAUDE_URL;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "instagram-ai-post");
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, SUPABASE, CLAUDE })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });
const FILES = path.join(SHOTS, "..", "instagram-ai-post-files");
fs.mkdirSync(FILES, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, page;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const claudeRequests = async () => (await fetch(`${CLAUDE}/__requests`)).json();

async function photo(name, width, height, hue) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,40%)"/><stop offset="1" stop-color="hsl(${hue + 40},55%,18%)"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${width * 0.3}" cy="${height * 0.6}" r="${Math.min(width, height) * 0.18}" fill="#f4f1ea"/>
    <text x="${width * 0.06}" y="${height * 0.14}" font-family="sans-serif" font-weight="700" font-size="${Math.round(height * 0.08)}" fill="#ffffff">${name}</text></svg>`;
  const file = path.join(FILES, `${name}.jpg`);
  fs.writeFileSync(file, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
  return file;
}

async function shots(name, target = page) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(300);
    await target.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`) });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, `${name} fits ${size.width}px`);
  }
  await page.setViewportSize(DESKTOP);
}

const files = {};
let itemId;
before(async () => {
  files.wedge = await photo("Wedge", 1600, 1200, 140);
  files.range = await photo("Range", 1200, 1500, 30);
  files.ref = await photo("Reference", 1200, 1200, 210);
  await fetch(`${SUPABASE}/__clear?tables=instagram_posts,instagram_post_media,item_photos,ai_usage`, { method: "POST" });
  await fetch(`${CLAUDE}/__reset`);
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 2 });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => assert.fail(`unexpected browser dialog: ${d.message()}`));
  await page.goto(`${BASE}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL(`${BASE}/`), page.click("button:text('Sign in')")]);

  // An item with a reference photo, uploaded the way References does it.
  await page.goto(`${BASE}/items/new`);
  await page.fill("#title", "56 degree wedge launch");
  await page.selectOption("#category", "Social ad");
  await page.selectOption("#product_line", "Wedges");
  await page.fill("#idea", "Launch posts for the new 56 degree wedge.");
  await Promise.all([page.waitForURL(/\/items\/[0-9a-f-]{36}$/), page.click("text=Create item")]);
  itemId = new URL(page.url()).pathname.split("/").pop();
  const up = await (await page.request.post(`${BASE}/api/items/${itemId}/photos/upload-url`, { data: { files: [{ name: "ref.jpg", type: "image/jpeg", size: fs.statSync(files.ref).size }] } })).json();
  const put = await fetch(`${SUPABASE}/storage/v1/object/upload/sign/item-photos/${up.uploads[0].path}?token=${up.uploads[0].token}`, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: fs.readFileSync(files.ref),
  });
  assert.equal(put.status, 200);
  assert.equal((await page.request.post(`${BASE}/api/items/${itemId}/photos`, { data: { path: up.uploads[0].path, caption: "Wedge on the green" } })).status(), 200);

  // An older post with a photo, so "From posts" has something.
  const { id } = await (await page.request.post(`${BASE}/api/instagram/posts`, { data: {} })).json();
  await page.goto(`${BASE}/instagram/${id}`);
  await page.getByTestId("ig-upload").setInputFiles(files.range);
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ig-media]").length === 1);
  await page.getByTestId("ig-caption").fill("Range day with the team.");
  await page.getByTestId("ig-save").click();
  await page.getByTestId("unsaved").waitFor({ state: "detached" });
});
after(async () => {
  await fetch(`${SUPABASE}/__reset`, { method: "POST" });
  await browser?.close();
});

test("ai post: upload and choose saved photos, the AI sees them, its post is applied", async () => {
  await page.goto(`${BASE}/instagram`);
  await Promise.all([page.waitForURL(/\/instagram\/[0-9a-f-]{36}$/), page.getByTestId("ig-new").click()]);
  const postId = new URL(page.url()).pathname.split("/").pop();
  const card = page.getByTestId("ai-build");
  assert.equal(await card.getByTestId("ai-build-go").isDisabled(), true, "needs a photo first");

  // Upload one, then choose two saved ones (an item reference and the other post's photo).
  await page.getByTestId("ig-upload").setInputFiles(files.wedge);
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ig-media]").length === 1);
  await card.getByTestId("ai-choose-saved").click();
  const picker = page.getByTestId("saved-photos");
  await picker.getByTestId("saved-photo").first().waitFor();
  assert.equal(await picker.getByTestId("saved-photo").count(), 2, "the item reference and the other post's photo; never this post's own");
  await shots("saved-photos", picker);
  await picker.locator('[data-ref^="item:"]').click();
  await picker.locator('[data-ref^="post:"]').click();
  await picker.getByTestId("saved-photos-add").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ig-media]").length === 3);
  const rows = (await state()).instagram_post_media.filter((m) => m.post_id === postId).sort((a, b) => a.position - b.position);
  assert.deepEqual(rows.map((r) => r.source), ["upload", "item_photo", "upload"]);
  assert.match(await card.getByTestId("ai-photo-count").innerText(), /3 photos/);
  // Linked to the item, so the AI gets its title and idea too.
  await page.getByTestId("ig-item").selectOption(itemId);
  await page.getByTestId("ig-save").click();
  await page.getByTestId("unsaved").waitFor({ state: "detached" });

  // Build: the three photos and the note go to Claude (Sonnet), logged in ai_usage.
  const before = (await claudeRequests()).length;
  await card.getByTestId("ai-brief").fill("Launch of the new 56 degree wedge. Fitting day on Saturday.");
  await card.getByTestId("ai-build-go").click();
  await card.getByTestId("ai-proposal").waitFor();
  const reqs = (await claudeRequests()).slice(before);
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].body.model, "claude-sonnet-5-5");
  const content = reqs[0].body.messages[0].content;
  assert.equal(content.filter((b) => b.type === "image").length, 3);
  assert.match(content[0].text, /"team_note":"Launch of the new 56 degree wedge\. Fitting day on Saturday\."/);
  assert.match(content[0].text, /"title":"56 degree wedge launch"/);
  const usage = (await state()).ai_usage.filter((u) => u.agent === "instagram_post_builder");
  assert.equal(usage.length, 1);

  assert.match(await card.getByTestId("ai-seen").innerText(), /3 photos of wedges/);
  assert.equal(await card.getByTestId("ai-caption").count(), 3);
  // The cover is the last photo (the mock reverses the order); photo 1 is suggested for removal.
  const slides = card.getByTestId("ai-slide");
  assert.deepEqual(await slides.evaluateAll((els) => els.map((e) => e.getAttribute("data-media"))), [rows[2].id, rows[1].id, rows[0].id]);
  assert.equal(await card.getByTestId("ai-remove").count(), 1);
  await card.getByTestId("ai-caption").nth(1).click();
  await card.getByTestId("ai-remove").check();
  await page.waitForFunction(() => !document.querySelector("[data-toast]"), null, { timeout: 10000 }).catch(() => null);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SHOTS, "proposal-1440.png"), fullPage: true });
  await page.setViewportSize(MOBILE);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, "proposal fits 390px");
  await page.screenshot({ path: path.join(SHOTS, "proposal-390.png"), fullPage: true });
  await page.setViewportSize(DESKTOP);

  await card.getByTestId("ai-apply").click();
  await page.locator("[data-toast]", { hasText: "Post built" }).waitFor();
  await card.getByTestId("ai-proposal").waitFor({ state: "detached" });
  const post = (await state()).instagram_posts.find((p) => p.id === postId);
  assert.match(post.caption, /^Open the face, trust the bounce\.\nLaunch of the new 56 degree wedge\./);
  assert.equal(post.crop_ratio, "4:5");
  assert.equal(post.format, "carousel");
  const after = (await state()).instagram_post_media.filter((m) => m.post_id === postId).sort((a, b) => a.position - b.position);
  assert.deepEqual(after.map((m) => m.id), [rows[2].id, rows[1].id], "cover first, the removed photo gone");
  // Framed around the AI's focus point (x 0.3): the crop sits left of centre where the photo is wide enough.
  const cover = after[0];
  assert.ok(Math.abs(cover.crop.w / cover.crop.h - (4 / 5) * (cover.height / cover.width)) < 0.01, "4:5 crop");
  assert.equal(await page.getByTestId("ig-caption").inputValue(), post.caption);
  await page.getByTestId("ai-build").scrollIntoViewIfNeeded();
  await page.setViewportSize(DESKTOP);
  await page.screenshot({ path: path.join(SHOTS, "applied-1440.png"), fullPage: true });
});

test("ai post: AI errors show in the card, and a post being published can't be rebuilt", async () => {
  const { id } = await (await page.request.post(`${BASE}/api/instagram/posts`, { data: {} })).json();
  const none = await page.request.post(`${BASE}/api/instagram/posts/${id}/ai-build`, { data: { brief: "" } });
  assert.equal(none.status(), 409);
  assert.match((await none.json()).error, /Add or pick at least one photo first/);

  await page.goto(`${BASE}/instagram/${id}`);
  await page.getByTestId("ig-upload").setInputFiles(files.wedge);
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ig-media]").length === 1);
  await fetch(`${CLAUDE}/__fail?status=529&type=overloaded_error&message=Overloaded`);
  try {
    await page.getByTestId("ai-build-go").click();
    await page.getByTestId("ai-build-error").waitFor();
  } finally {
    await fetch(`${CLAUDE}/__reset`);
  }
  await fetch(`${SUPABASE}/__patch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ table: "instagram_posts", match: { id }, set: { status: "publishing" } }) });
  assert.equal((await page.request.post(`${BASE}/api/instagram/posts/${id}/ai-build`, { data: {} })).status(), 409);
  await fetch(`${SUPABASE}/__patch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ table: "instagram_posts", match: { id }, set: { status: "draft" } }) });
});
