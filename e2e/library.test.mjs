// End-to-end tests for the Higgsfield library: AI examples and added assets in one grid, filters, Add (links and
// uploads), single and zip downloads, delete (with Higgsfield's copy), the home tile, and the state before
// migration 0011. Supabase and Higgsfield are the e2e/mock-*.mjs servers.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { unzipSync } from "fflate";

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
const HIGGSFIELD = process.env.E2E_HIGGSFIELD_URL;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "library");
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, SUPABASE, HIGGSFIELD, SHOTS })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });
const FILES = path.join(SHOTS, "..", "library-files");
fs.mkdirSync(FILES, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, context, page;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const objects = async () => (await fetch(`${SUPABASE}/__objects`)).json();
const higgsRequests = async () => (await fetch(`${HIGGSFIELD}/__requests`)).json();
const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const lib = () => page.getByTestId("library");
const cards = () => lib().getByTestId("library-card");
const toast = (text) => page.locator("[data-toast]", { hasText: text });

async function shots(name, { fullPage = false, prepare } = {}) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    if (prepare) await prepare();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}.png`), fullPage });
  }
  await page.setViewportSize(DESKTOP);
}

const ids = {
  item: crypto.randomUUID(),
  mine: crypto.randomUUID(),
  theirs: crypto.randomUUID(),
  job: crypto.randomUUID(),
};
const t = (minutesAgo) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

before(async () => {
  await fetch(`${SUPABASE}/__reset`, { method: "POST" });
  await fetch(`${HIGGSFIELD}/__reset`);
  await fetch(`${HIGGSFIELD}/__job?id=${ids.job}`);

  const img = (r, g, b) => sharp({ create: { width: 1200, height: 800, channels: 3, background: { r, g, b } } });
  const fairway = await img(60, 130, 80).png().toBuffer();
  const bunker = await img(200, 175, 120).png().toBuffer();
  fs.writeFileSync(path.join(FILES, "Range session.jpg"), await img(40, 70, 110).jpeg().toBuffer());
  fs.writeFileSync(path.join(FILES, "notes.txt"), "not media");

  await post(`${SUPABASE}/__seed`, {
    table: "marketing_items",
    rows: [{ id: ids.item, title: "Spring wedge launch", category: "Social ad", product_line: "Wedges" }],
  });
  const minePath = (ids.minePath = `${ids.item}/${crypto.randomUUID()}.png`);
  const theirsPath = `${ids.item}/${crypto.randomUUID()}.png`;
  await post(`${SUPABASE}/__object`, { key: `item-photos/${minePath}`, type: "image/png", base64: fairway.toString("base64") });
  await post(`${SUPABASE}/__object`, { key: `item-photos/${theirsPath}`, type: "image/png", base64: bunker.toString("base64") });
  await post(`${SUPABASE}/__seed`, {
    table: "item_photos",
    rows: [
      {
        id: ids.mine, item_id: ids.item, storage_path: minePath, source: "generated", status: "ready", caption: "Wedge on the fairway",
        prompt: "A matte wedge resting on a dewy fairway at sunrise", width: 1200, height: 800, provider: "higgsfield:z-image/turbo",
        provider_job_id: ids.job, created_at: t(30),
      },
      {
        id: ids.theirs, item_id: ids.item, storage_path: theirsPath, source: "generated", status: "ready", caption: "Bunker splash",
        prompt: "Sand exploding from a greenside bunker", width: 1200, height: 800, provider: "higgsfield:z-image/turbo",
        provider_job_id: crypto.randomUUID(), created_by: crypto.randomUUID(), created_at: t(60),
      },
    ],
  });

  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1), acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => assert.fail(`unexpected browser dialog: ${d.message()}`));
  await page.goto(`${BASE}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL(`${BASE}/`), page.click("button:text('Sign in')")]);
});
after(async () => {
  await browser?.close();
  // Leave nothing behind for the files that run after this one (they count rows and stored objects).
  await fetch(`${SUPABASE}/__reset`, { method: "POST" });
  await fetch(`${HIGGSFIELD}/__reset`);
});

test("library: AI examples from items show up, newest first, with item and delete rights", async () => {
  await page.goto(`${BASE}/library`);
  await assert.doesNotReject(cards().first().waitFor());
  assert.equal(await cards().count(), 2);
  const first = cards().nth(0);
  assert.match(await first.innerText(), /Wedge on the fairway[\s\S]*Spring wedge launch/);
  assert.ok(await first.getByRole("button", { name: "Delete Wedge on the fairway" }).isVisible());
  // Someone else's example: no delete button.
  assert.equal(await cards().nth(1).getByRole("button", { name: /^Delete/ }).count(), 0);
  // The rail links here.
  assert.ok(await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Library" }).first().isVisible());
});

test("library: Add copies Higgsfield links and refuses anything else", async () => {
  await page.goto(`${BASE}/library`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const dialog = page.getByTestId("library-add");
  await dialog.waitFor();
  await page.selectOption("#library-item", ids.item);
  await page.fill(
    "#library-links",
    [
      `${HIGGSFIELD}/library/hf_sunset_clip.mp4`,
      `${HIGGSFIELD}/library/hf_green_still.png`,
      "https://evil.example.com/x.png",
      `${HIGGSFIELD}/library/page.html`,
      `${HIGGSFIELD}/library/elsewhere`,
    ].join("\n"),
  );
  await shots("add-links", { prepare: () => dialog.waitFor() });
  await dialog.getByRole("button", { name: "Add links" }).click();
  await toast("2 added to the library").waitFor();
  const results = await dialog.getByTestId("library-add-results").innerText();
  assert.match(results, /Added[\s\S]*hf_sunset_clip\.mp4/);
  assert.match(results, /Not added[\s\S]*evil\.example\.com[\s\S]*Only links to Higgsfield results/);
  assert.match(results, /page\.html[\s\S]*isn't a JPG, PNG, WebP, MP4, MOV or WebM/);
  assert.match(results, /elsewhere[\s\S]*redirected somewhere other than Higgsfield/);
  // Only the failed links stay in the box.
  assert.doesNotMatch(await page.inputValue("#library-links"), /hf_sunset_clip/);
  await shots("add-results", { prepare: () => dialog.waitFor() });

  const db = await state();
  const added = db.media_assets;
  assert.equal(added.length, 2);
  assert.deepEqual(added.map((a) => a.kind).sort(), ["image", "video"]);
  assert.ok(added.every((a) => a.origin === "link" && a.item_id === ids.item && /^[0-9a-f-]{36}\.(mp4|png)$/.test(a.storage_path)));
  assert.equal(added.find((a) => a.kind === "video").title, "hf_sunset_clip");
  const stored = (await objects()).filter((o) => o.key.startsWith("media-library/"));
  assert.equal(stored.length, 2);

  await dialog.getByRole("button", { name: "Done" }).click();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=library-card]").length === 4);
});

test("library: Add uploads files and checks them by content", async () => {
  await page.goto(`${BASE}/library`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const dialog = page.getByTestId("library-add");
  await dialog.getByRole("tab", { name: "Upload files" }).click();
  await page.setInputFiles("[data-testid=library-file-input]", [path.join(FILES, "Range session.jpg"), path.join(FILES, "notes.txt")]);
  await toast("Added to the library").waitFor();
  const results = await dialog.getByTestId("library-add-results").innerText();
  assert.match(results, /Added[\s\S]*Range session\.jpg/);
  assert.match(results, /notes\.txt[\s\S]*isn't a JPG, PNG, WebP, MP4, MOV or WebM file/);
  const row = (await state()).media_assets.find((a) => a.origin === "upload");
  assert.equal(row.title, "Range session");
  assert.equal(row.content_type, "image/jpeg");
  assert.equal(row.width, 1200);
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=library-card]").length === 5);
});

test("library: filters by type and item", async () => {
  await page.goto(`${BASE}/library`);
  await cards().first().waitFor();
  assert.equal(await cards().count(), 5);
  await page.getByRole("radio", { name: /Videos/ }).click();
  assert.equal(await cards().count(), 1);
  assert.equal(await cards().first().getAttribute("data-kind"), "video");
  await page.getByRole("radio", { name: /Images/ }).click();
  assert.equal(await cards().count(), 4);
  await page.getByRole("radio", { name: /All/ }).click();
  await page.getByLabel("Item").selectOption("none");
  assert.equal(await cards().count(), 1, "only the upload has no item");
  await page.getByLabel("Item").selectOption("");
  await shots("grid", { fullPage: true });
});

test("library: downloads one file and a zip of several", async () => {
  await page.goto(`${BASE}/library`);
  await cards().first().waitFor();
  const [one] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Wedge on the fairway" }).click(),
  ]);
  assert.equal(one.suggestedFilename(), "Wedge on the fairway.png");
  const onePath = await one.path();
  assert.equal(fs.readFileSync(onePath).subarray(1, 4).toString(), "PNG");

  await page.getByLabel("Select Wedge on the fairway").check({ force: true });
  await page.getByLabel("Select hf_sunset_clip").check({ force: true });
  await page.getByLabel("Select Bunker splash").check({ force: true });
  const bar = page.getByTestId("selection-bar");
  assert.match(await bar.innerText(), /3 selected/);
  // Someone else's example is in the selection, so Delete counts only the two that can go.
  assert.match(await bar.getByRole("button", { name: /Delete/ }).innerText(), /Delete 2/);
  await shots("selection");
  const [zip] = await Promise.all([page.waitForEvent("download"), bar.getByRole("button", { name: "Download zip" }).click()]);
  assert.match(zip.suggestedFilename(), /^higgsfield-library-\d{4}-\d{2}-\d{2}\.zip$/);
  const entries = Object.keys(unzipSync(new Uint8Array(fs.readFileSync(await zip.path())))).sort();
  assert.deepEqual(entries, ["Bunker splash.png", "Wedge on the fairway.png", "hf_sunset_clip.mp4"]);
  await bar.getByRole("button", { name: "Clear" }).click();
  assert.equal(await page.getByTestId("selection-bar").count(), 0);
});

test("library: the viewer shows the prompt and plays videos", async () => {
  await page.goto(`${BASE}/library`);
  await page.getByRole("button", { name: "Open Wedge on the fairway" }).click();
  const viewer = page.getByTestId("library-viewer");
  await viewer.waitFor();
  assert.match(await viewer.innerText(), /AI example[\s\S]*Spring wedge launch[\s\S]*A matte wedge resting on a dewy fairway/);
  await shots("viewer", { prepare: () => viewer.waitFor() });
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Open hf_sunset_clip" }).click();
  assert.equal(await viewer.locator("video[controls]").count(), 1);
  await page.getByRole("button", { name: "Close" }).click();
});

test("library: delete removes the hub copy and asks Higgsfield to delete its copy", async () => {
  await page.goto(`${BASE}/library`);
  await page.getByRole("button", { name: "Delete Wedge on the fairway" }).click();
  const confirm = page.getByTestId("library-delete");
  await confirm.waitFor();
  const text = await confirm.innerText();
  assert.match(text, /can't be undone/);
  assert.match(text, /asks Higgsfield to delete its own copy/);
  assert.match(text, /removed from their item's References/);
  await shots("delete-confirm", { prepare: () => confirm.waitFor() });
  await confirm.getByRole("button", { name: "Delete for good" }).click();
  await toast("Deleted").waitFor();
  assert.equal(await page.getByRole("button", { name: "Open Wedge on the fairway" }).count(), 0);

  const deletes = (await higgsRequests()).filter((r) => r.method === "DELETE");
  assert.deepEqual(deletes.map((r) => r.path), [`/requests/${ids.job}`]);
  assert.equal(deletes[0].auth, "present");
  const db = await state();
  assert.equal(db.item_photos.some((p) => p.id === ids.mine), false);
  assert.equal((await objects()).some((o) => o.key === `item-photos/${ids.minePath}`), false, "the stored file is removed too");

  // A linked asset has no Higgsfield request id, so only the hub copy goes.
  await page.getByLabel("Select hf_green_still").check({ force: true });
  await page.getByTestId("selection-bar").getByRole("button", { name: /Delete/ }).click();
  assert.doesNotMatch(await confirm.innerText(), /asks Higgsfield/);
  await confirm.getByRole("button", { name: "Delete for good" }).click();
  await toast("Deleted").waitFor();
  assert.equal((await higgsRequests()).filter((r) => r.method === "DELETE").length, 1);
  assert.equal((await state()).media_assets.some((a) => a.title === "hf_green_still"), false);

  // The server refuses to delete someone else's example even when asked directly.
  const res = await page.evaluate(async (id) => (await fetch(`/api/library/assets/photo:${id}`, { method: "DELETE" })).status, ids.theirs);
  assert.equal(res, 403);
});

test("library: the home page shows the newest assets", async () => {
  await page.goto(`${BASE}/`);
  const tile = page.getByTestId("home-library");
  await tile.scrollIntoViewIfNeeded();
  assert.equal(await tile.locator("li").count(), 3);
  assert.ok(await tile.getByRole("link", { name: "Open library" }).isVisible());
  await shots("home-tile", { prepare: () => tile.scrollIntoViewIfNeeded() });
});

test("library: before migration 0011, examples still show and Add explains what to run", async () => {
  await fetch(`${SUPABASE}/__table?name=media_assets&missing=1`, { method: "POST" });
  try {
    await page.goto(`${BASE}/library`);
    assert.match(await page.getByTestId("library-setup").innerText(), /run migration 0011/);
    assert.ok(await page.getByRole("button", { name: "Add", exact: true }).isDisabled());
    assert.equal(await cards().count(), 1, "the remaining AI example");
    const res = await page.evaluate(async () => {
      const r = await fetch("/api/library/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ links: ["https://cdn.higgsfield.ai/a.png"] }),
      });
      return { status: r.status, body: await r.json() };
    });
    assert.equal(res.status, 503);
    assert.match(res.body.error, /Run migration 0011/);
  } finally {
    await fetch(`${SUPABASE}/__table?name=media_assets&missing=0`, { method: "POST" });
  }
});
