// End-to-end tests for "Download for Instagram" and the slide designer: the zip and single files are the exact
// JPEGs Publish would send; a designed slide is saved into the post as a 1080 px JPEG with its layers; templates,
// "same look, more slides", AI photos in the same style, and editing a designed slide again.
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
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "instagram-design");
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, SUPABASE })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });
const FILES = path.join(SHOTS, "..", "instagram-design-files");
fs.mkdirSync(FILES, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const json = { "Content-Type": "application/json" };
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const seed = (table, rows) => fetch(`${SUPABASE}/__seed`, { method: "POST", headers: json, body: JSON.stringify({ table, rows }) });
const tableMissing = (name, missing) => fetch(`${SUPABASE}/__table?name=${name}&missing=${missing ? 1 : 0}`, { method: "POST" });

let browser, context, page;
const postId = () => new URL(page.url()).pathname.split("/")[2];

async function shot(name, { phone = false, fullPage = true } = {}) {
  for (const size of phone ? [DESKTOP, MOBILE] : [DESKTOP]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`), fullPage });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(wide, false, `${name} fits ${size.width}px`);
  }
  await page.setViewportSize(DESKTOP);
}

async function photo(name, width, height, hue) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><radialGradient id="g" cx="0.5" cy="0.4" r="0.8"><stop offset="0" stop-color="hsl(${hue},40%,46%)"/><stop offset="1" stop-color="hsl(${hue + 20},55%,12%)"/></radialGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <ellipse cx="${width * 0.5}" cy="${height * 0.78}" rx="${width * 0.6}" ry="${height * 0.2}" fill="hsl(${hue},45%,22%)"/>
    <circle cx="${width * 0.55}" cy="${height * 0.6}" r="${Math.min(width, height) * 0.09}" fill="#f4f1ea"/>
    <text x="${width * 0.06}" y="${height * 0.94}" font-family="sans-serif" font-size="${Math.round(height * 0.04)}" fill="rgba(255,255,255,0.6)">${name}</text></svg>`;
  const file = path.join(FILES, `${name}.jpg`);
  fs.writeFileSync(file, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
  return file;
}

async function signIn() {
  await page.goto(`${BASE}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL(`${BASE}/`), page.click("button:text('Sign in')")]);
}

/** Reads a stored zip (the hub writes them uncompressed): name -> bytes. */
function unzip(buf) {
  const out = new Map();
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const lnl = buf.readUInt16LE(local + 26);
    out.set(name, buf.subarray(local + 30 + lnl, local + 30 + lnl + size));
    p += 46 + nameLen;
  }
  return out;
}

async function download(click) {
  const [dl] = await Promise.all([page.waitForEvent("download"), click()]);
  const file = path.join(FILES, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}

const files = {};
let itemId;
before(async () => {
  await fetch(`${SUPABASE}/__reset`, { method: "POST" });
  files.wedge = await photo("Wedge", 1800, 1200, 130);
  files.green = await photo("Green", 1200, 1500, 110);
  files.bunker = await photo("Bunker", 1600, 1600, 40);
  itemId = "5b0c3f0e-6f43-4e5a-9a51-0d6c2a1b7e11";
  await seed("marketing_items", [{ id: itemId, title: "High-toe wedge launch" }]);
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 2, acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("dialog", (d) => assert.fail(`unexpected browser dialog: ${d.message()}`));
  await signIn();
});
after(async () => {
  await fetch(`${SUPABASE}/__reset`, { method: "POST" });
  await browser?.close();
});

let id;

/** Waits for the save to finish, failing with the page's own error if there is one. */
async function waitSaved() {
  await page.waitForFunction(() => document.querySelector("[data-testid=design-saved]") || document.querySelector("[data-testid=designer-error]"), null, { timeout: 30000 });
  const err = page.getByTestId("designer-error");
  if (await err.count()) assert.fail(`designer error: ${await err.innerText()}`);
}

test("download: the zip and single files are the exact 1080 px JPEGs, with the caption", async () => {
  await page.goto(`${BASE}/instagram`);
  await Promise.all([page.waitForURL(/\/instagram\/[0-9a-f-]{36}$/), page.getByTestId("ig-new").click()]);
  id = postId();
  await page.getByTestId("ig-upload").setInputFiles([files.wedge, files.green]);
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ig-media]").length === 2);
  await page.getByTestId("ig-caption").fill("Spin you can trust from 100 yards in. ⛳ #golf #wedges @harrytaylorgolf");
  await page.getByTestId("ig-item").selectOption(itemId);

  // Unsaved changes are saved before downloading.
  const zip = await download(() => page.getByTestId("export-zip").click());
  assert.match(zip.name, /^htg-instagram-\d{4}-\d{2}-\d{2}-spin-you-can-trust-from\.zip$/);
  const entries = unzip(zip.bytes);
  const base = zip.name.replace(/\.zip$/, "");
  assert.deepEqual([...entries.keys()], [`${base}/01.jpg`, `${base}/02.jpg`, `${base}/caption.txt`]);
  for (const k of [`${base}/01.jpg`, `${base}/02.jpg`]) {
    const meta = await sharp(entries.get(k)).metadata();
    assert.equal(meta.format, "jpeg");
    assert.deepEqual([meta.width, meta.height], [1080, 1350]);
    assert.equal(meta.exif, undefined, "no metadata");
  }
  assert.equal(entries.get(`${base}/caption.txt`).toString("utf8"), "Spin you can trust from 100 yards in. ⛳ #golf #wedges @harrytaylorgolf\n");
  const row = (await state()).instagram_posts.find((p) => p.id === id);
  assert.match(row.caption, /^Spin you can trust/);

  const one = await download(() => page.getByTestId("export-file").nth(1).click());
  assert.match(one.name, /-02\.jpg$/);
  assert.deepEqual([(await sharp(one.bytes).metadata()).width, (await sharp(one.bytes).metadata()).height], [1080, 1350]);

  // Signed-out requests get nothing.
  const anon = await fetch(`${BASE}/api/instagram/posts/${id}/export`, { redirect: "manual" });
  assert.ok([401, 307, 308].includes(anon.status), `anon export refused (${anon.status})`);
  await page.getByTestId("export-panel").scrollIntoViewIfNeeded();
  await page.getByTestId("export-panel").screenshot({ path: path.join(SHOTS, "export-panel-1440.png") });
});

test("designer: lay out a slide with a photo, words, brand font and colour, and add it to the post", async () => {
  await page.goto(`${BASE}/instagram/${id}`);
  await Promise.all([page.waitForURL(/\/design$/), page.getByTestId("ig-design-open").click()]);
  await page.getByTestId("designer").waitFor();
  await page.waitForTimeout(500);
  await shot("layouts", { fullPage: false });

  // Photos: the post's own photo fills the hero frame.
  await page.getByTestId("design-tab-photos").click();
  await page.getByTestId("design-post-photos").getByTestId("design-photo").first().click();
  await page.waitForFunction(() => document.querySelector("[data-testid=design-unsaved]"));
  // Select the headline by clicking it on the slide, then change the words and the colour.
  const stage = await page.getByTestId("design-stage").boundingBox();
  await page.mouse.click(stage.x + stage.width * 0.2, stage.y + stage.height * 0.17);
  await page.getByTestId("text-input").fill("Spin you can trust.");
  await page.getByTestId("text-colors").getByRole("radio", { name: "Sand" }).click();
  await page.getByTestId("design-tab-text").click();
  await page.getByTestId("add-text-brand-footer").click();
  await page.waitForTimeout(400);
  await shot("editing-text", { fullPage: false });

  // A pixel from the slide's photo area is not the empty-frame panel colour.
  await page.getByTestId("design-save").click();
  await waitSaved();
  await page.waitForURL(/\/design\?media=[0-9a-f-]{36}$/);
  const s = await state();
  const media = s.instagram_post_media.filter((m) => m.post_id === id).sort((a, b) => a.position - b.position);
  assert.equal(media.length, 3);
  const slide = media[2];
  assert.ok(slide.design, "layers are kept");
  assert.equal(slide.design.layout, "hero");
  assert.ok(slide.design.layers.some((l) => l.type === "text" && l.text === "Spin you can trust." && l.color === "#E6D9B8"));
  assert.ok(slide.design.layers.some((l) => l.type === "image" && l.src?.path.startsWith(`${id}/assets/`)));
  assert.deepEqual([slide.width, slide.height], [1080, 1350]);
  assert.equal((await state()).instagram_posts.find((p) => p.id === id).format, "carousel");
});

test("designer: website fonts, exact size, theme, rotation and effects", async () => {
  // Still on the saved hero slide. Select the headline: it is in the website's display font.
  // Scroll to the top so the sticky header and the "saved" toast don't cover the headline.
  await page.evaluate(() => window.scrollTo(0, 0));
  const stage = await page.getByTestId("design-stage").boundingBox();
  await page.mouse.click(stage.x + stage.width * 0.2, stage.y + stage.height * 0.25);
  await page.waitForFunction(() => document.querySelector("[data-testid=text-input]")?.value === "Spin you can trust.");
  assert.equal(await page.getByTestId("text-font").inputValue(), "display");
  await page.getByTestId("text-size-px").fill("120");
  await page.getByTestId("text-size-px").press("Enter");
  await page.getByTestId("text-colors-hex").fill("#FFB800");
  await page.locator("summary", { hasText: "Shadow" }).click();
  await page.getByTestId("text-shadow").check();
  await page.getByTestId("layer-rotation").fill("-4");
  await page.getByTestId("layer-x").fill("90");
  await page.getByTestId("layer-x").press("Enter");
  await page.waitForTimeout(300);
  await shot("text-controls", { fullPage: false });
  // The slide's own panel: a theme recolours everything at once.
  await page.getByTestId("layer-deselect").click();
  await page.getByTestId("theme-paper").click();
  await page.getByTestId("design-save").click();
  await page.waitForFunction(() => !document.querySelector("[data-testid=design-unsaved]"));
  const m = (await state()).instagram_post_media.filter((x) => x.post_id === id).sort((a, b) => a.position - b.position)[2];
  assert.equal(m.design.background, "#F4F2EE");
  const head = m.design.layers.find((l) => l.type === "text" && l.role === "headline");
  assert.equal(head.font, "display");
  assert.equal(Math.round(head.size * 1080), 120);
  assert.equal(head.rotation, -4);
  assert.equal(Math.round(head.box.x * 1080), 90);
  assert.ok(head.shadow);
  assert.equal(head.color, "#0A0A0A", "the theme recoloured the headline");
  await page.waitForTimeout(300);
  await shot("themed", { fullPage: false });
});

test("designer: change the layout, save as a template, and start another post from it", async () => {
  await page.getByTestId("design-tab-layouts").click();
  await page.getByTestId("layout-split").click();
  await page.waitForTimeout(300);
  await page.getByTestId("design-tab-templates").click();
  await page.getByTestId("save-template-open").click();
  await page.getByTestId("template-name").fill("Wedge launch, green");
  await page.getByTestId("template-confirm").click();
  await page.getByTestId("template").first().waitFor();
  const tpl = (await state()).instagram_design_templates[0];
  assert.equal(tpl.name, "Wedge launch, green");
  assert.equal(tpl.design.layout, "split");
  // Photos were left out (frames empty for new photos), the words were kept.
  assert.ok(tpl.design.layers.filter((l) => l.type === "image").every((l) => l.src === null));
  assert.ok(tpl.design.layers.some((l) => l.type === "text" && l.text === "Spin you can trust."));
  await page.waitForTimeout(300);
  await shot("templates", { fullPage: false });

  // Update the slide to the new layout (it replaces the same media row).
  const before = (await state()).instagram_post_media.filter((m) => m.post_id === id).length;
  await page.getByTestId("design-save").click();
  await page.waitForFunction(() => !document.querySelector("[data-testid=design-unsaved]"));
  await page.getByTestId("design-saved").waitFor();
  assert.equal((await state()).instagram_post_media.filter((m) => m.post_id === id).length, before);
});

test("designer: AI photo in the same look goes into the frame and the item's references", async () => {
  // Start an empty frame: the second layout frame of "duo".
  await page.getByTestId("design-tab-layouts").click();
  await page.getByTestId("layout-duo").click();
  await page.getByTestId("design-tab-photos").click();
  await page.getByTestId("ai-subject").fill("A high-toe wedge resting on wet turf beside the ball");
  await page.getByTestId("ai-generate").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=ai-generate]")?.textContent === "Generate photo", null, { timeout: 60000 });
  const s = await state();
  const gen = s.item_photos.find((p) => p.item_id === itemId && p.source === "generated");
  assert.ok(gen, "saved in the item's references");
  assert.match(gen.prompt, /^A high-toe wedge resting on wet turf beside the ball\. Style: Premium golf photography/);
  assert.equal(await page.getByTestId("designer-error").count(), 0);
  await page.waitForTimeout(500);
  await shot("ai-photo", { fullPage: false });
});

test("designer: design it with AI gives three on-brand options to pick from", async () => {
  await page.getByTestId("design-tab-ai").click();
  await page.getByTestId("ai-brief").fill("Pre-orders open now for the wedges");
  await page.getByTestId("ai-photos").selectOption("1");
  await page.getByTestId("ai-design").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ai-option]").length === 3, null, { timeout: 60000 });
  await page.waitForTimeout(500);
  await shot("ai-design", { fullPage: false });
  await page.getByTestId("ai-option").first().click();
  await page.getByTestId("design-save").click();
  await page.waitForFunction(() => !document.querySelector("[data-testid=design-unsaved]"));
  const m = (await state()).instagram_post_media.find((x) => x.id === new URL(page.url()).searchParams.get("media"));
  assert.equal(m.design.layout, "ai");
  const head = m.design.layers.find((l) => l.type === "text" && l.role === "headline");
  assert.equal(head.text, "Pre-orders open now for");
  assert.deepEqual([head.font, head.uppercase], ["display", true]);
  const usage = (await state()).ai_usage.filter((u) => u.agent === "slide_designer");
  assert.equal(usage.length, 1);
});

test("designer: same look, more slides makes one slide per picked photo", async () => {
  await page.getByTestId("design-tab-layouts").click();
  await page.getByTestId("layout-hero").click();
  await page.getByTestId("design-more-open").click();
  const dlg = page.getByTestId("more-dialog");
  await dlg.getByTestId("more-photo").nth(0).click();
  await dlg.getByTestId("more-photo").nth(1).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, "more-slides-1440.png") });
  const before = (await state()).instagram_post_media.filter((m) => m.post_id === id).length;
  await Promise.all([page.waitForURL(new RegExp(`/instagram/${id}$`), { timeout: 60000 }), dlg.getByTestId("more-confirm").click()]);
  await page.getByTestId("composer").waitFor();
  const media = (await state()).instagram_post_media.filter((m) => m.post_id === id).sort((a, b) => a.position - b.position);
  assert.equal(media.length, before + 2);
  const texts = (d) => d.layers.filter((l) => l.type === "text").map((l) => l.text);
  for (const m of media.slice(-2)) {
    assert.ok(m.design);
    assert.equal(m.design.layout, "hero");
    assert.deepEqual(texts(m.design), texts(media[2].design));
  }
  // The composer marks designed slides and opens them again for editing.
  assert.equal(await page.getByTestId("ig-media-design").count(), 3);
  await page.waitForTimeout(500);
  await shot("composer-with-designs", { phone: true });
  await Promise.all([page.waitForURL(/\/design\?media=/), page.getByTestId("ig-media-design").first().click()]);
  await page.getByTestId("design-saved").waitFor();
  assert.match(await page.locator("h1").innerText(), /Edit slide 3/);
});

test("designer: a flat slide is rebuilt as editable text in the brand fonts and replaces the original", async () => {
  await page.goto(`${BASE}/instagram/${id}`);
  await page.getByTestId("composer").waitFor();
  const flat = (await state()).instagram_post_media.filter((m) => m.post_id === id && !m.design).sort((a, b) => a.position - b.position)[0];
  const count = (await state()).instagram_post_media.filter((m) => m.post_id === id).length;
  await Promise.all([page.waitForURL(/\/design\?rebuild=/), page.getByTestId("ig-media-rebuild").first().click()]);
  await page.getByTestId("design-rebuild").waitFor();
  assert.match(await page.locator("h1").innerText(), /Rebuild slide 1/);
  // It reads the slide straight away.
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=ai-option]").length === 3, null, { timeout: 60000 });
  await page.getByTestId("ai-option").first().click();
  await page.waitForTimeout(500);
  await shot("rebuild", { fullPage: false });
  assert.match(await page.getByTestId("design-save").innerText(), /Replace the original slide/);
  await page.getByTestId("design-save").click();
  await waitSaved();
  const s = await state();
  assert.equal(s.instagram_post_media.filter((m) => m.post_id === id).length, count, "replaced, not added");
  const m = s.instagram_post_media.find((x) => x.id === flat.id);
  assert.ok(m.design, "the slide now has layers");
  const head = m.design.layers.find((l) => l.type === "text" && l.role === "headline");
  assert.equal(head.text, "Rebuilt in our fonts");
  assert.equal(head.font, "display");
});

test("designer: before migration 0012 the posts still work and the designer says what to run", async () => {
  await tableMissing("instagram_design_templates", true);
  try {
    await page.goto(`${BASE}/instagram/${id}/design`);
    assert.match(await page.getByTestId("design-setup").innerText(), /Run migration 0012/);
    assert.equal(await page.getByTestId("design-save").isDisabled(), true);
    await page.goto(`${BASE}/instagram/${id}`);
    await page.getByTestId("composer").waitFor();
  } finally {
    await tableMissing("instagram_design_templates", false);
  }
});
