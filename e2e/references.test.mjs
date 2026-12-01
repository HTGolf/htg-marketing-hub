// End-to-end tests for the guided brief (new item form, clarifying questions) and References (uploads, Google
// search ideas, AI examples). Supabase storage, Claude and the image generator are the e2e/mock-*.mjs servers.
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
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const CLAUDE = process.env.E2E_CLAUDE_URL;
const SUPABASE = process.env.E2E_SUPABASE_URL;
const HIGGSFIELD = process.env.E2E_HIGGSFIELD_URL;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "phase3");
for (const [k, v] of Object.entries({ BASE, BARE, EMAIL, PASSWORD, CLAUDE, SUPABASE, HIGGSFIELD, SHOTS })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });
const FILES = path.join(SHOTS, "..", "phase3-files");
fs.mkdirSync(FILES, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, context, page;
const items = {};
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const objects = async () => (await fetch(`${SUPABASE}/__objects`)).json();
const claudeRequests = async () => (await fetch(`${CLAUDE}/__requests`)).json();
const higgsRequests = async () => (await fetch(`${HIGGSFIELD}/__requests`)).json();
const props = (r) => r.body.output_config?.format?.schema?.properties ?? {};
const userText = (r) => {
  const c = r.body.messages?.[0]?.content;
  return typeof c === "string" ? c : c.filter((b) => b.type === "text").map((b) => b.text).join("\n");
};
const toast = (text) => page.locator("[data-toast]", { hasText: text });
const refs = () => page.getByTestId("references");
const cards = () => refs().getByTestId("photo-card");
const itemId = () => new URL(page.url()).pathname.split("/").pop();

/** Screenshots at 1440 and 390 px: <name>-1440.png and <name>-390.png. */
async function shots(name, { fullPage = false, prepare } = {}) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    if (prepare) await prepare();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`), fullPage });
  }
  await page.setViewportSize(DESKTOP);
}
const scrollToRefs = () => page.evaluate(() => document.getElementById("references")?.scrollIntoView());

async function newItem({ title, category = "Commercial", productLine = "Wedges", idea, brief = {} }) {
  await page.goto(`${BASE}/items/new`);
  await page.fill("#title", title);
  await page.selectOption("#category", category);
  await page.selectOption("#product_line", productLine);
  await page.fill("#idea", idea);
  for (const [label, value] of Object.entries(brief)) await page.getByLabel(label, { exact: true }).fill(value);
  await Promise.all([page.waitForURL(/\/items\/[0-9a-f-]{36}$/), page.click("text=Create item")]);
  return page.url();
}
const itemRow = async (id) => (await state()).marketing_items.find((i) => i.id === id);

before(async () => {
  // Test images: real JPG and PNG, and an SVG (one named honestly, one pretending to be a PNG).
  const make = (r, g, b) => sharp({ create: { width: 1600, height: 1000, channels: 3, background: { r, g, b } } });
  fs.writeFileSync(path.join(FILES, "bunker.jpg"), await make(196, 170, 120).jpeg().toBuffer());
  fs.writeFileSync(path.join(FILES, "green.png"), await make(60, 120, 70).png().toBuffer());
  fs.writeFileSync(path.join(FILES, "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  fs.writeFileSync(path.join(FILES, "sneaky.png"), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');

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
  await fetch(`${HIGGSFIELD}/__reset`);
});
after(async () => {
  await browser?.close();
});

test("brief: the minimal path still creates an item", async () => {
  await page.goto(`${BASE}/items/new`);
  assert.equal(await page.getByTestId("brief-strength").getAttribute("data-level"), "Minimal");
  items.minimal = await newItem({ title: "Gloves quick idea", productLine: "Gloves and Accessories", idea: "Rain gloves in a downpour." });
  const row = await itemRow(itemId());
  assert.equal(row.brief, null, "no brief stored for the minimal path");
  const panel = page.getByTestId("brief-panel");
  assert.match(await panel.innerText(), /No brief yet/);
  assert.ok(await panel.getByRole("button", { name: "Add a brief" }).isVisible());
});

test("brief: an in-depth brief is stored and shown", async () => {
  await page.goto(`${BASE}/items/new`);
  await page.selectOption("#product_line", "Junior Sets");
  // Placeholders adapt to the product line.
  assert.match(await page.getByLabel("Audience", { exact: true }).getAttribute("placeholder"), /Parents/);
  const brief = {
    Goal: "Get parents to take the junior fitting quiz",
    Audience: "Parents of 6 to 12 year old golfers",
    "Key message": "Clubs that grow with your child",
    "Tone and feel": "Warm, encouraging, golden-hour light",
    "Must include": "A real fitting moment with a height chart",
    "Must avoid": "Discount talk",
    "Where it will run": "Instagram Reels and YouTube",
  };
  await page.fill("#title", "Junior fitting film");
  await page.fill("#idea", "A child grows through three sets of clubs.");
  for (const [label, value] of Object.entries(brief)) await page.getByLabel(label, { exact: true }).fill(value);
  const meter = page.getByTestId("brief-strength");
  assert.equal(await meter.getAttribute("data-level"), "In depth");
  await shots("new-item-brief", { fullPage: true });
  await Promise.all([page.waitForURL(/\/items\/[0-9a-f-]{36}$/), page.click("text=Create item")]);
  items.deep = page.url();
  const row = await itemRow(itemId());
  assert.equal(row.brief.goal, brief.Goal);
  assert.equal(row.brief.placements, brief["Where it will run"]);
  const panel = page.getByTestId("brief-panel");
  assert.match(await panel.innerText(), /Get parents to take the junior fitting quiz/);
  assert.equal(await panel.getByTestId("brief-strength").getAttribute("data-level"), "In depth");
});

test("clarifying questions: answers are saved and reach the Creative Director", async () => {
  await fetch(`${CLAUDE}/__reset`);
  await newItem({ title: "Wedge launch, open brief", idea: "Launch film for the new wedge. Not sure yet where it runs." });
  await fetch(`${CLAUDE}/__delay?ms=600`);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page.getByRole("button", { name: "Checking the brief…" }).waitFor();
  const dialog = page.getByTestId("intake-dialog");
  await dialog.getByRole("heading", { name: "A few quick questions first" }).waitFor();
  await fetch(`${CLAUDE}/__delay?ms=0`);
  const questions = dialog.getByTestId("intake-question");
  assert.equal(await questions.count(), 2);
  const use = dialog.getByRole("button", { name: "Use my answers and generate" });
  assert.ok(await use.isDisabled(), "nothing to use until something is answered");
  await questions.nth(0).getByRole("button", { name: "Instagram Reels" }).click();
  assert.equal(await questions.nth(0).getByRole("button", { name: "Instagram Reels" }).getAttribute("aria-pressed"), "true");
  await questions.nth(1).getByRole("textbox").fill("Harry and one junior golfer");
  await shots("clarifying-questions");
  await use.click();
  await page.getByText("Nobody has designed more wedges").waitFor();

  const row = await itemRow(itemId());
  assert.deepEqual(row.brief.clarifications, [
    { question: "Where will this run first?", answer: "Instagram Reels" },
    { question: "Who should be on camera?", answer: "Harry and one junior golfer" },
  ]);
  const reqs = await claudeRequests();
  assert.equal(reqs.filter((r) => "ready" in props(r)).length, 1, "the check runs once");
  const cd = reqs.find((r) => "concept" in props(r));
  assert.match(userText(cd), /Q: Where will this run first\?\nA: Instagram Reels/);
  assert.match(userText(cd), /Q: Who should be on camera\?\nA: Harry and one junior golfer/);
  const panel = page.getByTestId("brief-panel");
  await panel.getByRole("button", { name: /Show full brief and 2 answers/ }).click();
  assert.match(await panel.getByTestId("brief-clarifications").innerText(), /Where will this run first\?\s*Instagram Reels/);

  // Regenerate all: already asked, so the check does not ask again.
  await fetch(`${CLAUDE}/__reset`);
  await page.getByRole("button", { name: "Regenerate all" }).click();
  for (let i = 0; i < 100 && !(await claudeRequests()).some((r) => "verdict" in props(r)); i++) await page.waitForTimeout(100);
  const again = await claudeRequests();
  assert.ok(again.some((r) => "ready" in props(r)), "the check ran");
  assert.ok(again.some((r) => "concept" in props(r)), "and generation followed");
  assert.equal(await dialog.isVisible(), false, "no second round of questions");
});

test("clarifying questions: skipping still generates and is remembered", async () => {
  await fetch(`${CLAUDE}/__reset`);
  await newItem({ title: "Gap wedge teaser", idea: "Short teaser. Not sure who should be in it." });
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const dialog = page.getByTestId("intake-dialog");
  await dialog.getByRole("button", { name: "Skip and generate anyway" }).click();
  await page.getByText("Nobody has designed more wedges").waitFor();
  const row = await itemRow(itemId());
  assert.deepEqual(
    row.brief.clarifications.map((c) => c.answer),
    ["", ""],
    "skipped questions are kept with empty answers",
  );
  const cd = (await claudeRequests()).find((r) => "concept" in props(r));
  assert.match(userText(cd), /QUESTIONS ALREADY ASKED THAT THE TEAM CHOSE TO SKIP[^\n]*\n- Where will this run first\?/);
});

test("clarifying questions: a failing check never blocks generation", async () => {
  await fetch(`${CLAUDE}/__reset`);
  await fetch(`${CLAUDE}/__failIntake`);
  try {
    await newItem({ title: "Glove care tips", productLine: "Gloves and Accessories", idea: "Not sure about anything yet." });
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    await page.getByText("Nobody has designed more wedges").waitFor();
    assert.equal(await page.getByTestId("intake-dialog").isVisible(), false, "no questions shown");
    const reqs = await claudeRequests();
    assert.ok(reqs.some((r) => "ready" in props(r)), "the check was attempted");
    assert.ok(reqs.some((r) => "concept" in props(r)), "generation went ahead");
  } finally {
    await fetch(`${CLAUDE}/__reset`);
  }
});

test("references: upload, caption, reject non-images, view and delete", async () => {
  await page.goto(items.deep);
  await refs().getByText("No reference photos yet").waitFor();
  const input = refs().locator('input[type="file"]');
  await input.setInputFiles([path.join(FILES, "bunker.jpg"), path.join(FILES, "green.png")]);
  await toast("2 photos added").waitFor();
  assert.equal(await cards().count(), 2);
  const id = itemId();
  let stored = await objects();
  assert.equal(stored.filter((o) => o.key.startsWith(`item-photos/${id}/`)).length, 2);
  for (const o of stored) assert.match(o.key, /^item-photos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png)$/, "generated storage paths");
  // Signed URLs, never public ones.
  const src = await cards().first().locator("img").getAttribute("src");
  assert.match(src, /\/storage\/v1\/object\/sign\/item-photos\/.+\?token=/);

  // Caption and tag.
  const first = cards().first();
  await first.getByRole("button", { name: "Edit caption and tag" }).click();
  await first.getByLabel("Caption").fill("Low sun across the bunker lip");
  await first.getByLabel("Tag").selectOption("Location");
  await first.getByRole("button", { name: "Save", exact: true }).click();
  await toast("Photo details saved").waitFor();
  assert.equal(await first.getByTestId("photo-caption").innerText(), "Low sun across the bunker lip");
  const rows = (await state()).item_photos.filter((p) => p.item_id === id);
  assert.ok(rows.some((p) => p.caption === "Low sun across the bunker lip" && p.tag === "Location"));
  assert.equal(await first.locator("img").getAttribute("alt"), "Low sun across the bunker lip");

  // An SVG is refused by name and type in the browser...
  await input.setInputFiles(path.join(FILES, "logo.svg"));
  await refs().getByRole("alert").getByText("logo.svg isn't a JPG, PNG or WebP image.").waitFor();
  // ...and one pretending to be a PNG is refused by its content on the server, and removed from storage.
  await input.setInputFiles(path.join(FILES, "sneaky.png"));
  await refs().getByRole("alert").getByText(/sneaky\.png: That file isn't a JPG, PNG or WebP image\./).waitFor();
  assert.equal(await cards().count(), 2);
  stored = await objects();
  assert.equal(stored.filter((o) => o.key.startsWith(`item-photos/${id}/`)).length, 2, "the fake is not kept");

  // Lightbox.
  await first.getByRole("button", { name: /View larger: Low sun across the bunker lip/ }).click();
  const box = page.getByTestId("lightbox");
  await box.getByRole("heading", { name: "Low sun across the bunker lip" }).waitFor();
  await page.keyboard.press("Escape");
  await box.waitFor({ state: "hidden" });

  await page.reload();
  await shots("references-photos", { prepare: scrollToRefs });

  // Delete, with a confirm step.
  const second = cards().filter({ hasNotText: "Low sun across the bunker lip" });
  await second.getByRole("button", { name: "Delete photo" }).click();
  await second.getByRole("alertdialog").getByRole("button", { name: "Keep" }).waitFor();
  await second.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
  await toast("Photo deleted").waitFor();
  assert.equal(await cards().count(), 1);
  stored = await objects();
  assert.equal(stored.filter((o) => o.key.startsWith(`item-photos/${id}/`)).length, 1);
});

test("references: the planner sees the photos as visual direction", async () => {
  await fetch(`${CLAUDE}/__reset`);
  await page.goto(items.deep);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page.getByText("Nobody has designed more wedges").waitFor();
  const cd = (await claudeRequests()).find((r) => "concept" in props(r));
  const content = cd.body.messages[0].content;
  assert.ok(Array.isArray(content), "photos are sent as content blocks");
  const images = content.filter((b) => b.type === "image");
  assert.equal(images.length, 1);
  assert.equal(images[0].source.type, "base64");
  assert.equal(images[0].source.media_type, "image/jpeg");
  const meta = await sharp(Buffer.from(images[0].source.data, "base64")).metadata();
  assert.ok(Math.max(meta.width, meta.height) <= 1024, "downscaled before sending");
  assert.match(userText(cd), /REFERENCE PHOTOS FROM THE TEAM/);
  assert.match(userText(cd), /Reference 1 \[Location\]: Low sun across the bunker lip/);
});

test("references: Google search ideas are safe links", async () => {
  await page.goto(items.deep);
  await refs().getByRole("button", { name: "Find more on Google" }).click();
  const ideas = refs().getByTestId("search-ideas");
  await ideas.waitFor();
  const links = ideas.getByRole("link");
  assert.equal(await links.count(), 6);
  const texts = (await links.allInnerTexts()).map((t) => t.replace(/\(opens in a new tab\)/, "").trim());
  assert.ok(texts.includes("wedge sole macro grind"), "quotes are stripped");
  assert.ok(texts.includes("golf workshop bench"), "site: operators are stripped");
  for (let i = 0; i < 6; i++) {
    const a = links.nth(i);
    const href = await a.getAttribute("href");
    const u = new URL(href);
    assert.equal(u.origin + u.pathname, "https://www.google.com/search");
    assert.equal(u.searchParams.get("tbm"), "isch");
    assert.equal(u.searchParams.get("q"), texts[i]);
    assert.equal(await a.getAttribute("target"), "_blank");
    assert.equal(await a.getAttribute("rel"), "noopener noreferrer");
  }
  const usage = (await state()).ai_usage.filter((u) => u.agent === "image_search");
  assert.ok(usage.length >= 1, "search ideas are logged as AI usage");
  await shots("references-google", { prepare: scrollToRefs });
});

test("references: an AI example is generated, saved and badged", async () => {
  await fetch(`${HIGGSFIELD}/__reset`);
  await page.goto(items.deep);
  const id = itemId();
  await refs().getByRole("button", { name: "Generate an example" }).click();
  const dialog = page.getByTestId("example-dialog");
  const prompt = dialog.getByLabel("Prompt");
  await page.waitForFunction(() => /golden hour/.test(document.querySelector("[data-testid=example-dialog] textarea")?.value ?? ""));
  await prompt.fill(`${await prompt.inputValue()} Wedge resting on the fringe.`);
  await dialog.getByRole("radio", { name: "Square" }).click();
  await shots("generate-example");
  await dialog.getByRole("button", { name: "Generate example" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.locator("[data-testid=photo-card][data-source=generated]").first().waitFor();
  const card = page.locator("[data-testid=photo-card][data-source=generated][data-status=ready]");
  await card.waitFor({ timeout: 30000 });
  await toast("AI example ready").waitFor();
  assert.match(await card.getByTestId("ai-badge").innerText(), /AI example/);

  const hreqs = await higgsRequests();
  const submit = hreqs.find((r) => r.method === "POST" && r.path === "/z-image/turbo");
  assert.ok(submit, "submitted to the image generator");
  assert.equal(submit.auth, "present");
  assert.equal(submit.body.aspect_ratio, "1:1");
  assert.match(submit.body.prompt, /Wedge resting on the fringe\.$/);
  assert.ok(hreqs.some((r) => /^\/requests\/.+\/status$/.test(r.path)), "polled for status");

  const s = await state();
  const photo = s.item_photos.find((p) => p.item_id === id && p.source === "generated");
  assert.equal(photo.status, "ready");
  assert.match(photo.storage_path, new RegExp(`^${id}/[0-9a-f-]{36}\\.png$`));
  assert.match(photo.prompt, /Wedge resting on the fringe/);
  const usage = s.ai_usage.find((u) => u.id === photo.usage_id);
  assert.equal(usage.agent, "image_example");
  assert.equal(usage.model, "higgsfield:z-image/turbo");
  assert.equal(Number(usage.cost_usd), 0.012);
  assert.ok((await objects()).some((o) => o.key === `item-photos/${photo.storage_path}` && o.type === "image/png"), "stored in our bucket");
  await page.reload();
  await shots("references-ai-example", { prepare: scrollToRefs });
});

test("references: without the image generator keys the button explains what to add", async () => {
  // The bare server has no image generator configured (same sign-in, same data).
  await page.goto(items.deep.replace(BASE, BARE));
  const button = refs().getByRole("button", { name: "Generate an example" });
  assert.ok(await button.isDisabled());
  assert.equal(
    await refs().getByTestId("images-not-connected").innerText(),
    "Add HIGGSFIELD_API_KEY and HIGGSFIELD_API_SECRET in Vercel to generate examples.",
  );
  await shots("images-not-connected", { prepare: scrollToRefs });
  await page.goto(`${BARE}/settings`);
  const conn = await page.getByTestId("connection-images").innerText();
  assert.match(conn, /Not connected[\s\S]*HIGGSFIELD_API_KEY[\s\S]*HIGGSFIELD_API_SECRET/);
  await shots("settings-images-not-connected", {
    prepare: () => page.evaluate(() => document.querySelector("[data-testid=connection-images]")?.scrollIntoView({ block: "center" })),
  });
  await page.goto(`${BASE}/settings`);
  assert.match(await page.getByTestId("connection-images").innerText(), /Connected[\s\S]*Higgsfield/);
});
