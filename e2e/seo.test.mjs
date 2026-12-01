// End-to-end tests for the SEO area: the site audit against e2e/mock-site.mjs (a fake store with deliberate
// problems), Search and AI, press release drafting with the mock model, the backlink tracker and SSRF refusals.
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
const BARE = process.env.E2E_BARE_URL;
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const CLAUDE = process.env.E2E_CLAUDE_URL;
const SUPABASE = process.env.E2E_SUPABASE_URL;
const SITE = process.env.E2E_SITE_URL;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "seo");
for (const [k, v] of Object.entries({ BASE, BARE, EMAIL, PASSWORD, CLAUDE, SUPABASE, SITE })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });
const FILES = path.join(SHOTS, "files");
fs.mkdirSync(FILES, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, context, page;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
const claudeRequests = async () => (await fetch(`${CLAUDE}/__requests`)).json();
const suggestionCalls = async () => (await claudeRequests()).filter((r) => "enough_data" in (r.body.output_config?.format?.schema?.properties ?? {}));
const pressCalls = async () => (await claudeRequests()).filter((r) => "headline" in (r.body.output_config?.format?.schema?.properties ?? {}));
const siteRequests = async (clear = false) => (await fetch(`${SITE}/__requests${clear ? "?clear=1" : ""}`)).json();
const setTable = (name, missing) => fetch(`${SUPABASE}/__table?name=${name}&missing=${missing ? 1 : 0}`, { method: "POST" });

/** Screenshots at 1440 and 390 px: <name>-1440.png and <name>-390.png. */
async function shots(name, { fullPage = false, prepare } = {}) {
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    if (prepare) await prepare();
    await page.waitForTimeout(300);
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

async function waitForAuditDone(timeout = 120_000) {
  await page.waitForFunction(
    () => {
      const btn = document.querySelector("[data-testid=run-audit]");
      return btn && !btn.disabled && !document.querySelector("[data-testid=audit-progress]");
    },
    null,
    { timeout },
  );
}

before(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1), acceptDownloads: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => d.accept());
  await login(page, BASE);
  await fetch(`${CLAUDE}/__reset`);
  await fetch(`${SITE}/__version?v=1`);
  // node --test runs the files in name order, so seo-fix and seo-keywords (which audit too) come first: start clean.
  await fetch(`${SUPABASE}/__clear?tables=seo_audits,seo_fix_changes,seo_fix_ticks,seo_fix_drafts`, { method: "POST" });
});
after(async () => {
  await fetch(`${SITE}/__delay?ms=0`).catch(() => {});
  await browser?.close();
});

test("seo: nav entry on the rail and the phone tab bar", async () => {
  await page.goto(`${BASE}/`);
  const rail = page.locator("aside nav[aria-label=Main] a[href='/seo']");
  assert.equal(await rail.count(), 1);
  await page.setViewportSize(MOBILE);
  const tab = page.locator("nav.glass-dock a[href='/seo']");
  assert.ok(await tab.isVisible(), "SEO tab on phones");
  await tab.click();
  await page.waitForURL(`${BASE}/seo`);
  assert.equal(await tab.getAttribute("aria-current"), "page");
  await page.setViewportSize(DESKTOP);
});

test("seo: not set up without SEO_SITE_URL, calm notice without the migration", async () => {
  // Cookies are per host, not per port, so the bare server gets its own browser context.
  const bareContext = await browser.newContext({ viewport: DESKTOP });
  const bare = await bareContext.newPage();
  await login(bare, BARE);
  await bare.goto(`${BARE}/seo`);
  const panel = bare.getByTestId("seo-not-set-up");
  assert.match(await panel.innerText(), /isn't set up yet[\s\S]*SEO_SITE_URL/);
  assert.equal(await bare.getByTestId("run-audit").count(), 0);
  page = bare;
  await shots("seo-not-set-up");
  await bareContext.close();
  page = context.pages()[0];

  await setTable("seo_audits", true);
  try {
    await page.goto(`${BASE}/seo`);
    assert.match(await page.getByTestId("seo-missing").innerText(), /migration 0006/);
    await page.goto(`${BASE}/`);
    assert.ok(await page.locator("h1").first().isVisible(), "Home still works");
  } finally {
    await setTable("seo_audits", false);
  }
});

test("seo: opening the page never audits; Run audit polls to completion with a score and issues", async () => {
  await siteRequests(true);
  await page.goto(`${BASE}/seo`);
  assert.ok(await page.getByTestId("seo-no-audit").isVisible());
  await page.reload();
  assert.equal((await siteRequests()).length, 0, "page loads fetch nothing from the site");

  const steps = [];
  page.on("request", (r) => {
    if (/\/api\/seo\/audits\/[^/]+\/step$/.test(r.url())) steps.push(r.url());
  });
  await fetch(`${SITE}/__delay?ms=250`);
  await page.getByTestId("run-audit").click();
  await page.getByTestId("audit-progress").waitFor();
  await shots("audit-running");
  await fetch(`${SITE}/__delay?ms=0`);
  await waitForAuditDone();
  await page.getByTestId("audit-score").waitFor();
  assert.ok(steps.length >= 3, `the browser polled several steps (${steps.length})`);

  const score = Number(await page.getByTestId("score-value").innerText());
  assert.ok(score > 0 && score < 100, `score is between 0 and 100 (${score})`);
  const db = await state();
  const run = db.seo_audits.find((a) => a.status === "done");
  assert.ok(run, "the run was saved as done");
  assert.equal(run.state, null, "working state is cleared");
  assert.equal(run.score, score);
  const codes = run.issues.map((i) => i.code);
  for (const c of [
    "title_missing",
    "title_length",
    "description_missing",
    "description_duplicate",
    "h1_multiple",
    "heading_order",
    "images_missing_alt",
    "no_lang",
    "page_error",
    "redirect_chain",
    "broken_links",
    "sitemap_bad_urls",
    "jsonld_invalid",
    "ai_crawlers_blocked",
    "llms_txt_missing",
    "thin_content",
  ]) {
    assert.ok(codes.includes(c), `found ${c} (got ${codes.join(", ")})`);
  }
  const broken = run.issues.find((i) => i.code === "broken_links");
  assert.ok(broken.items.some((i) => i.url === `${SITE}/pages/missing`), "the broken internal link is listed");
  const offsite = run.issues.find((i) => i.code === "offsite_redirect");
  assert.deepEqual(offsite.items.map((i) => i.url), [`${SITE}/go-away`], "the off-site redirect was reported, not followed");
  assert.ok(!run.issues.find((i) => i.code === "page_error").items.some((i) => i.url.endsWith("/go-away")));

  // Polite and safe: robots.txt respected, a generic user agent, never left the site.
  const reqs = await siteRequests();
  assert.ok(!reqs.some((r) => r.path.startsWith("/cart")), "robots.txt Disallow respected");
  assert.ok(reqs.every((r) => /SiteAudit/.test(r.ua)), "generic user agent");
  assert.ok(!reqs.some((r) => r.path.includes("?")), "no query-string URLs crawled");
  // No password page: exactly as before. SEO_STOREFRONT_PASSWORD is set on this server but never used.
  assert.ok(!reqs.some((r) => r.method === "POST" || r.path.startsWith("/password")), "no storefront sign-in");
  assert.ok(reqs.every((r) => r.cookie === null), "no cookies sent");
  assert.equal(run.summary.prelaunch, undefined, "not marked pre-launch");
  assert.equal(run.site.storefront, "open");
  assert.ok(!run.issues.some((i) => i.expected), "nothing marked expected until launch");
  assert.equal(await page.getByTestId("prelaunch-label").count(), 0);

  // The UI shows the issues with their copy.
  assert.ok((await page.getByTestId("issue").count()) >= 10);
  assert.match(await page.getByTestId("category-ai").innerText(), /AI search readiness/);
  assert.match(await page.getByTestId("site-checks").innerText(), /Sitemap[\s\S]*6 addresses across 1 sitemap\b/);
  await shots("audit-results", { fullPage: true });

  const issue = page.locator("[data-testid=issue][data-code=broken_links]");
  await issue.locator("summary").click();
  const text = await issue.innerText();
  assert.match(text, /Why it matters[\s\S]*How to fix[\s\S]*Navigation/i);
  assert.match(text, /\/pages\/missing/);
  await shots("issue-detail", { prepare: () => issue.scrollIntoViewIfNeeded() });

  await siteRequests(true);
  await page.reload();
  await page.getByTestId("audit-score").waitFor();
  assert.equal((await siteRequests()).length, 0, "reloading shows the saved audit without fetching the site");
});

test("seo: a second run shows fixed, new and still-open issues and a trend", async () => {
  await fetch(`${SITE}/__version?v=2`);
  await page.goto(`${BASE}/seo`);
  await page.getByTestId("run-audit").click();
  await page.getByTestId("audit-progress").waitFor();
  await waitForAuditDone();
  await page.getByTestId("audit-diff").waitFor();
  const fixed = await page.getByTestId("diff-fixed").innerText();
  assert.match(fixed, /Pages without a title/);
  assert.match(fixed, /Structured data that can't be read/);
  const added = await page.getByTestId("diff-new").innerText();
  assert.match(added, /\/pages\/new-broken/);
  await page.getByTestId("diff-open").locator("summary").click();
  assert.match(await page.getByTestId("diff-open").innerText(), /\/pages\/missing/);
  assert.equal(await page.locator("[data-testid=audit-history] tbody tr").count(), 2);
  assert.ok(await page.getByTestId("score-trend").isVisible());
  await shots("history-diff", { prepare: () => page.getByTestId("audit-diff").scrollIntoViewIfNeeded() });

  // Category filter.
  await page.goto(`${BASE}/seo?category=ai`);
  const codes = await page.locator("[data-testid=issue]").evaluateAll((els) => els.map((e) => e.dataset.code));
  assert.deepEqual(codes.sort(), ["ai_crawlers_blocked", "llms_txt_missing"]);
});

test("seo: CSV export of the issue list", async () => {
  await page.goto(`${BASE}/seo`);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-csv").click()]);
  assert.match(download.suggestedFilename(), /^seo-audit-\d{4}-\d{2}-\d{2}\.csv$/);
  const file = path.join(FILES, download.suggestedFilename());
  await download.saveAs(file);
  const csv = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Severity,Category,Issue,Address,Detail,Why it matters,How to fix");
  assert.ok(lines.some((l) => l.startsWith("critical,Links,Links to pages that don't work,") && l.includes("/pages/new-broken")));
  assert.ok(lines.length > 15);
});

test("seo: How to improve on the audit tab is generated only on a button press and then read back", async () => {
  const before = (await suggestionCalls()).length;
  await page.goto(`${BASE}/seo`);
  const panel = page.getByTestId("suggestions-seo");
  await panel.waitFor();
  assert.equal(await panel.getAttribute("data-state"), "empty");
  assert.equal((await suggestionCalls()).length, before, "opening the page never calls the model");
  await panel.getByTestId("suggestions-get").click();
  await panel.getByTestId("suggestions-list").waitFor();
  const prompt = (await suggestionCalls()).at(-1).body.messages[0].content;
  assert.match(prompt.split("\n")[0], /latest site audit/);
  assert.match(prompt, /"score_out_of_100":\d+/);
  assert.match(prompt, /"top_issues":\[\{"issue":"[^"]+","severity":"critical"[^}]*"pages_affected":\d+/);
  assert.match(await panel.innerText(), /Fix the missing page titles first/);
  await page.reload();
  await panel.getByTestId("suggestions-list").waitFor();
  assert.equal(await panel.getAttribute("data-state"), "saved");
  assert.equal((await suggestionCalls()).length, before + 1);
  const row = (await state()).ai_suggestions.find((r) => r.scope === "seo");
  assert.equal(row.scope_key, "latest");
});

test("seo: Search and AI shows Search Console as not connected, AI readiness and tracked questions", async () => {
  // The bare server has no Search Console variables (the main one talks to e2e/mock-google.mjs). Cookies are per
  // host, not per port, so it gets its own browser context.
  const bareContext = await browser.newContext({ viewport: DESKTOP });
  const bare = await bareContext.newPage();
  await login(bare, BARE);
  await bare.goto(`${BARE}/seo/search`);
  assert.match(await bare.getByTestId("google-card").innerText(), /Not connected[\s\S]*GSC_SITE_URL/);
  assert.match(await bare.getByTestId("opps-empty").innerText(), /once Search Console is connected/);
  await bareContext.close();
  await page.goto(`${BASE}/seo/search`);
  const ai = await page.getByTestId("ai-readiness").innerText();
  assert.match(ai, /GPTBot \(OpenAI\)\s+Blocked in robots\.txt/);
  assert.match(ai, /ClaudeBot \(Anthropic\)\s+Allowed/);
  await page.fill("#new-question", "best junior golf sets for a 10 year old");
  await page.click("text=Track question");
  const q = page.getByTestId("question").filter({ hasText: "best junior golf sets" });
  await q.waitFor();
  await q.getByRole("button", { name: "Log a result" }).click();
  await q.getByLabel("AI engine").selectOption("Perplexity");
  await q.getByLabel("HTG mentioned?").selectOption("yes");
  await q.getByLabel("Notes").fill("Listed third, after two big brands");
  await q.getByRole("button", { name: "Save" }).click();
  await q.getByText("HTG mentioned in 1 of 1 checks").waitFor();
  const db = await state();
  assert.equal(db.seo_question_results.length, 1);
  assert.equal(db.seo_question_results[0].engine, "Perplexity");
  assert.equal(db.seo_question_results[0].mentioned, true);
  await shots("ai-search", { fullPage: true });
});

let pressUrl;
test("seo: press draft with AI is cleaned, saved, and never redrafted on reload", async () => {
  await fetch(`${CLAUDE}/__reset`);
  await page.goto(`${BASE}/seo/press`);
  assert.match(await page.getByTestId("press-note").innerText(), /sponsored or nofollow[\s\S]*uncertain/);
  await page.fill("#press-topic", "Harry Taylor Golf launches the Tour Wedge with several sole grinds.");
  await Promise.all([page.waitForURL(/\/seo\/press\/[0-9a-f-]{36}$/), page.click("text=Create draft")]);
  pressUrl = page.url();
  assert.match(await page.inputValue("#boilerplate"), /^About Harry Taylor Golf\n[\s\S]*PGA member/);
  assert.equal((await pressCalls()).length, 0, "creating a release calls no model");

  await page.getByTestId("draft-ai").click();
  await page.waitForFunction(() => document.querySelector("#headline")?.value.length > 0);
  const headline = await page.inputValue("#headline");
  assert.ok(headline.length <= 100 && !headline.includes("*"), `clean headline under 100 (${headline.length})`);
  const body = await page.inputValue("#body");
  assert.ok(body.includes("[QUOTE FROM HARRY TAYLOR]"));
  assert.ok(!body.includes("This is the wedge I always wanted"), "the invented quote is gone");
  const anchors = await page.locator("[data-testid=anchors] input[aria-label$=address]").evaluateAll((els) => els.map((e) => e.value));
  assert.ok(anchors.length >= 1 && anchors.every((u) => u.startsWith(SITE)), `links only to the audited site: ${anchors.join(", ")}`);
  assert.equal((await page.inputValue("#keywords")).split(",").length, 5);

  const calls = await pressCalls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, "claude-haiku-5-5", "cheapest model");
  assert.match(calls[0].body.messages[0].content, /SITE PAGES YOU MAY LINK TO[^\n]*\n- http:\/\/127\.0\.0\.1/);
  const db = await state();
  assert.equal(db.ai_usage.filter((u) => u.agent === "press").length, 1, "logged in ai_usage as press");
  const row = db.seo_press_releases[0];
  assert.equal(row.headline, headline);
  assert.ok(row.drafted_at);

  await page.reload();
  await page.waitForFunction(() => document.querySelector("#headline")?.value.length > 0);
  assert.equal(await page.inputValue("#headline"), headline, "the saved draft is shown");
  assert.match(await page.getByTestId("draft-meta").innerText(), /opening this page never calls the AI/);
  assert.equal((await pressCalls()).length, 1, "zero model calls on reload");
  await shots("press-draft", { fullPage: true });

  // Edit and save, copy, download.
  await page.fill("#contact", "Media contact: Jane Doe, press@example.com");
  await page.getByTestId("save-press").click();
  await page.locator("[data-toast]", { hasText: "Press release saved" }).waitFor();
  assert.equal((await state()).seo_press_releases[0].contact, "Media contact: Jane Doe, press@example.com");
  await page.getByTestId("copy-press").click();
  await page.locator("[data-toast]", { hasText: "Copied" }).waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copied.startsWith(`${headline}\n`));
  assert.match(copied, /\[CITY, STATE\], Dec\. 1, 2026 – Harry Taylor Golf today announced/);
  assert.match(copied, /About Harry Taylor Golf[\s\S]*Jane Doe[\s\S]*###\n$/);
  assert.ok(!/\*\*|#{1,3} /.test(copied.replace(/###\n$/, "")), "no markdown");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-press").click()]);
  assert.match(download.suggestedFilename(), /^harry-taylor-golf-launches.*\.txt$/);
  const file = path.join(FILES, "press.txt");
  await download.saveAs(file);
  assert.equal(fs.readFileSync(file, "utf8"), copied);
});

test("seo: tracker saves the submission, adds pasted backlinks and checks them", async () => {
  await page.goto(pressUrl);
  await page.selectOption("#status", "published");
  await page.fill("#submitted_on", "2026-11-20");
  await page.fill("#cost_usd", "$99.00");
  await page.fill("#package_name", "Starter");
  await page.fill("#report_url", "https://reports.example.com/r/1");
  await page.click("text=Save submission");
  await page.locator("[data-toast]", { hasText: "Submission details saved" }).waitFor();
  const saved = (await state()).seo_press_releases[0];
  assert.deepEqual([saved.status, saved.submitted_on, Number(saved.cost_usd), saved.package_name], ["published", "2026-11-20", 99, "Starter"]);

  await page.getByTestId("toggle-bulk").click();
  await page.fill(
    "#bulk",
    [`${SITE}/press/follow\tDaily Golf\t2026-11-21\tunknown`, `${SITE}/press/sponsored, Sponsored Wire, 2026-11-22, yes`, `${SITE}/press/no-link, Old News`, `${SITE}/press/gone`, "not a link"].join("\n"),
  );
  await page.click("text=Add all");
  await page.locator("[data-toast]", { hasText: "4 links added" }).waitFor();
  await page.getByText("Skipped lines without an https link: not a link").waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=backlink]").length === 4);

  await page.getByTestId("check-links").click();
  await page.locator("[data-toast]", { hasText: "Links checked" }).waitFor();
  await page.waitForFunction(() => !document.querySelector("[data-testid=backlink][data-status=unchecked]"));
  const rows = await page.getByTestId("backlink").evaluateAll((els) =>
    els.map((e) => [e.querySelector("a").textContent.replace(/^https?:\/\/[^/]+/, ""), e.dataset.status, e.querySelector("[data-testid=dofollow]").textContent]),
  );
  assert.deepEqual(rows, [
    ["/press/follow", "live", "yes"],
    ["/press/sponsored", "live", "no"],
    ["/press/no-link", "no_link", "unknown"],
    ["/press/gone", "gone", "unknown"],
  ]);
  assert.match(await page.getByTestId("link-totals").innerText(), /2 live · 1 followed · 4 total/);
  await shots("tracker", { prepare: () => page.getByTestId("tracker").scrollIntoViewIfNeeded() });

  await page.goto(`${BASE}/seo/press`);
  assert.match(await page.getByTestId("total-live").innerText(), /2/);
  assert.match(await page.getByTestId("total-dofollow").innerText(), /1/);
  assert.match(await page.getByTestId("total-spend").innerText(), /\$99/);
});

test("seo: SSRF: private and IP-literal backlinks are refused, http is refused at entry", async () => {
  await page.goto(pressUrl);
  const addLink = () => page.getByTestId("add-backlink").getByRole("button", { name: "Add link" }).click();
  // http on a public host is refused when adding.
  await page.fill("#bl-url", "http://example.com/story");
  await addLink();
  await page.getByText("Each link must be a full https:// address").waitFor();
  for (const url of ["https://10.0.0.1/admin", "https://169.254.169.254/latest/meta-data/", "https://intranet/"]) {
    await page.fill("#bl-url", url);
    await addLink();
    await page.locator("[data-testid=backlink]", { hasText: url }).waitFor();
  }
  await page.getByTestId("check-links").click();
  await page.locator("[data-toast]", { hasText: "Links checked" }).waitFor();
  for (const url of ["https://10.0.0.1/admin", "https://169.254.169.254/latest/meta-data/", "https://intranet/"]) {
    const row = page.locator("[data-testid=backlink]", { hasText: url });
    await page.waitForFunction((u) => [...document.querySelectorAll("[data-testid=backlink]")].find((e) => e.textContent.includes(u))?.dataset.status === "refused", url);
    assert.match(await row.innerText(), /Not allowed[\s\S]*Not checked: /);
  }
  const db = await state();
  for (const b of db.seo_backlinks.filter((x) => !x.url.startsWith(SITE))) assert.equal(b.check_status, "refused", b.url);
});
