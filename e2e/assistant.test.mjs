// End-to-end tests for the assistant chat, against the built app with the mock Supabase and the scripted
// mock Claude (e2e/mock-claude.mjs plays the model: it calls get_performance for "How did ads do", proposes a
// calendar entry for 'Add an email called "..." on YYYY-MM-DD', and turns tool results into replies).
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
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const EMAIL2 = process.env.E2E_EMAIL2;
const PASSWORD2 = process.env.E2E_PASSWORD2;
const CLAUDE = process.env.E2E_CLAUDE_URL;
const SUPABASE = process.env.E2E_SUPABASE_URL;
const SHOTS = process.env.E2E_SHOTS_DIR;
for (const [k, v] of Object.entries({ BASE, EMAIL, PASSWORD, EMAIL2, PASSWORD2, CLAUDE, SUPABASE, SHOTS })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

let browser, context, page;
const state = async () => (await fetch(`${SUPABASE}/__state`)).json();
/** Calendar entries made in these tests (the app tests leave others behind). */
const TITLES = ["Wedge week email", "Decline me", "Never mind"];
const ourEntries = async () => (await state()).calendar_entries.filter((e) => TITLES.includes(e.title));
const claudeRequests = async () => (await fetch(`${CLAUDE}/__requests`)).json();
const resetClaude = () => fetch(`${CLAUDE}/__reset`);

async function signIn(p, email, password) {
  await p.goto(`${BASE}/login`);
  await p.fill("#email", email);
  await p.fill("#password", password);
  await Promise.all([p.waitForURL(`${BASE}/`), p.click("button:text('Sign in')")]);
}

before(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1) });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => assert.fail(`unexpected browser dialog: ${d.message()}`));
  await signIn(page, EMAIL, PASSWORD);
});
after(async () => {
  await browser?.close();
});

/** Screenshots at 1440 and 390 px wide: assistant-<name>-1440.png and assistant-<name>-390.png. */
async function shots(name) {
  await page.waitForLoadState("networkidle");
  for (const size of [DESKTOP, MOBILE]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(250);
    // Phones: what the user sees scrolled to the latest message (a full-page capture misplaces the
    // fixed tab bar and sticky composer).
    const phone = size.width < 1024;
    if (phone) await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(phone ? 150 : 0);
    await page.screenshot({ path: path.join(SHOTS, `assistant-${name}-${size.width}.png`), fullPage: !phone });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} fits ${size.width}px`);
  }
  await page.setViewportSize(DESKTOP);
}

const composer = () => page.getByLabel("Message the assistant");
async function ask(text) {
  await composer().fill(text);
  await composer().press("Enter");
}
const assistantReplies = () => page.getByTestId("assistant-message");
const card = () => page.getByTestId("approval-card").last();

/** A calendar date `days` from today in the app's default time zone (America/New_York). */
function isoInDays(days) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longDate = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
const usd = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(n);

let firstConversation = null;
let approvedCallId = null;

test("assistant: nav link, empty chat and starters", async () => {
  await resetClaude();
  await Promise.all([page.waitForURL(/\/assistant$/), page.locator("aside").getByRole("link", { name: "Assistant" }).click()]);
  await page.getByRole("heading", { name: "What can I help with?" }).waitFor();
  for (const s of ["How did ads do this week?", "What's left to plan for the junior sets shoot?", "Draft three hook ideas for a wedge ad"]) {
    assert.ok(await page.getByRole("button", { name: s }).isVisible(), `starter: ${s}`);
  }
  assert.ok(await page.getByText("Your chats will show up here.").first().isVisible());
  await shots("empty");
  // Phones: every section is in the bottom dock, which scrolls sideways; the account menu repeats a few.
  await page.setViewportSize(MOBILE);
  const tabs = page.locator("nav[aria-label=Main]").last();
  assert.deepEqual(await tabs.getByRole("link").allInnerTexts(), ["Home", "Items", "Calendar", "Products", "Assistant", "SEO", "Instagram", "Agents", "Library", "Brand", "Settings"]);
  // A section past the edge can be reached by tapping it in the dock, and it stays in view afterwards.
  await Promise.all([page.waitForURL(/\/instagram$/), tabs.getByRole("link", { name: "Instagram" }).click()]);
  await page.getByRole("heading", { name: "Instagram posts" }).waitFor();
  const current = page.locator("nav[aria-label=Main]").last().locator('[aria-current="page"]');
  await current.waitFor();
  const box = await current.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= MOBILE.width, "the current tab is fully on screen");
  await Promise.all([page.waitForURL(/\/assistant$/), page.locator("nav[aria-label=Main]").last().getByRole("link", { name: "Assistant" }).click()]);
  await page.getByLabel("Account").click();
  assert.ok(await page.getByRole("link", { name: "Settings" }).last().isVisible());
  await page.setViewportSize(DESKTOP);
});

test("assistant: answers a performance question with the live numbers", async () => {
  await resetClaude();
  await page.goto(`${BASE}/assistant`);
  await page.getByRole("button", { name: "How did ads do this week?" }).click();
  await page.waitForURL(/\/assistant\?c=[0-9a-f-]{36}$/);
  firstConversation = new URL(page.url()).searchParams.get("c");
  const reply = assistantReplies().filter({ hasText: "Meta ad spend" });
  await reply.waitFor();

  // Expected 7-day totals, worked out from the fixture: days 1..7 before today.
  let spend = 0, value = 0, sales = 0;
  for (let k = 1; k <= 7; k++) {
    const m = fx.metaDay(k);
    if (m) {
      spend += m.spend;
      value += m.purchaseValue;
    }
    sales += fx.shopDay(k).sales;
  }
  const text = await reply.innerText();
  assert.ok(text.includes(usd(spend)), `spend ${usd(spend)} in: ${text}`);
  assert.ok(text.includes(usd(value)), `attributed sales ${usd(value)} in: ${text}`);
  assert.ok(text.includes(usd(sales)), `Shopify sales ${usd(sales)} in: ${text}`);
  const today = fx.laToday();
  assert.ok(text.includes(fx.addDays(today, -7)) && text.includes(fx.addDays(today, -1)), "date range cited");
  assert.ok(await page.getByTestId("activity").filter({ hasText: "Checked performance · 7 days" }).isVisible());
  assert.equal(await page.getByTestId("user-message").first().innerText(), "How did ads do this week?");

  // Chat list: titled by the first message, newest first.
  assert.match(await page.getByTestId("conversation-list").first().getByRole("link").first().innerText(), /^How did ads do this week\?\nToday$/);

  // What the app sent: the Creative Director's default model, every tool, cached system prompt, history kept.
  const reqs = (await claudeRequests()).filter((r) => r.body.stream === true);
  assert.equal(reqs.length, 2, "one call to get the tool use, one to answer");
  for (const r of reqs) {
    assert.equal(r.body.model, "claude-sonnet-5-5");
    assert.equal(r.body.tools.length, 15);
    assert.deepEqual(r.body.system[0].cache_control, { type: "ephemeral" });
    assert.match(r.body.system[0].text, /BRAND VISION/);
    assert.match(r.body.system[1].text, /^Today is .*America\/Los_Angeles/);
    assert.equal(r.headers["anthropic-workspace-id"], "wrkspc_e2e_placeholder");
  }
  const second = reqs[1].body.messages;
  assert.equal(second.length, 3);
  assert.equal(second[1].content[0].type, "thinking", "reasoning from this turn is sent back unchanged");
  assert.equal(second[2].content[0].type, "tool_result");
  const usage = (await state()).ai_usage.filter((u) => u.agent === "assistant");
  assert.equal(usage.length, 2, "every model call is recorded");
  assert.ok(usage.every((u) => u.model === "claude-sonnet-5-5" && Number(u.cost_usd) > 0));

  // A reload shows the same thread from the database.
  await page.reload();
  await assistantReplies().filter({ hasText: "Meta ad spend" }).waitFor();
  await shots("answer");
});

const ENTRY_DAY = isoInDays(20);

test("assistant: approving a proposed calendar entry adds it", async () => {
  await resetClaude();
  await page.goto(`${BASE}/assistant`);
  await ask(`Add an email called "Wedge week email" on ${ENTRY_DAY}`);
  await card().waitFor();
  const c = card();
  assert.match(await c.innerText(), /Add to the calendar/);
  const lines = (await c.locator("dl").innerText()).replace(/\s+/g, " ");
  assert.match(lines, /Title Wedge week email/);
  assert.match(lines, /Channel Email/);
  assert.match(lines, new RegExp(`Start date ${longDate(ENTRY_DAY)}`));
  assert.match(lines, /Status Planned/);
  assert.equal((await ourEntries()).length, 0, "nothing changes before approval");
  assert.ok(await page.getByText("Approve or decline the change above").isVisible());
  await shots("approval");

  approvedCallId = await c.getAttribute("data-call-id");
  await c.getByRole("button", { name: "Approve" }).click();
  await c.getByTestId("approval-outcome").filter({ hasText: "Approved and done." }).waitFor();
  await assistantReplies().filter({ hasText: "Added \"Wedge week email\" to the calendar" }).waitFor();
  const entries = await ourEntries();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, "Wedge week email");
  assert.equal(entries[0].channel, "Email");
  assert.equal(entries[0].start_date, ENTRY_DAY);

  await page.goto(`${BASE}/calendar?month=${ENTRY_DAY.slice(0, 7)}`);
  await page.locator("[data-testid=month-grid] button[data-bar^='entry:']", { hasText: "Wedge week email" }).first().waitFor();
});

test("assistant: a change can be approved only once", async () => {
  assert.ok(approvedCallId);
  const again = await page.request.post(`${BASE}/api/assistant`, { data: { action: "approve", callId: approvedCallId } });
  assert.equal(again.status(), 409);
  assert.match((await again.json()).error, /already approved/);
  const decline = await page.request.post(`${BASE}/api/assistant`, { data: { action: "decline", callId: approvedCallId } });
  assert.equal(decline.status(), 409);
  // Arguments sent from the browser are ignored: only the stored call can run.
  const forged = await page.request.post(`${BASE}/api/assistant`, {
    data: { action: "approve", callId: approvedCallId, input: { title: "Forged" } },
  });
  assert.equal(forged.status(), 409);
  assert.equal((await ourEntries()).length, 1);
});

test("assistant: declining changes nothing, and moving on closes a waiting change", async () => {
  await resetClaude();
  await page.goto(`${BASE}/assistant`);
  await ask(`Add an email called "Decline me" on ${ENTRY_DAY}`);
  await card().getByRole("button", { name: "Decline" }).waitFor();
  const declinedId = await card().getAttribute("data-call-id");
  await card().getByRole("button", { name: "Decline" }).click();
  await card().getByTestId("approval-outcome").filter({ hasText: "Declined. Nothing changed." }).waitFor();
  await assistantReplies().filter({ hasText: "Understood, I left it as it is." }).waitFor();
  assert.equal((await ourEntries()).length, 1, "still only the approved entry");
  const late = await page.request.post(`${BASE}/api/assistant`, { data: { action: "approve", callId: declinedId } });
  assert.equal(late.status(), 409);

  // A new message while a change waits: the change expires and can't be approved later.
  await ask(`Add an email called "Never mind" on ${ENTRY_DAY}`);
  const waiting = page.getByTestId("approval-card").filter({ hasText: "Never mind" });
  await waiting.getByRole("button", { name: "Approve" }).waitFor();
  const skippedId = await waiting.getAttribute("data-call-id");
  await page.getByRole("button", { name: "Send" }).waitFor();
  await ask("Actually, leave it for now.");
  await page.getByTestId("approval-card").filter({ hasText: "Never mind" }).getByTestId("approval-outcome").filter({ hasText: "Not approved" }).waitFor();
  const expired = await page.request.post(`${BASE}/api/assistant`, { data: { action: "approve", callId: skippedId } });
  assert.equal(expired.status(), 409);
  assert.equal((await ourEntries()).length, 1);
});

test("assistant: another user cannot read or approve someone else's chat", async () => {
  assert.ok(firstConversation && approvedCallId);
  const other = await browser.newContext({ viewport: DESKTOP });
  const p2 = await other.newPage();
  try {
    await signIn(p2, EMAIL2, PASSWORD2);
    const api = await p2.request.get(`${BASE}/api/assistant?conversation=${firstConversation}`);
    assert.equal(api.status(), 404);
    await p2.goto(`${BASE}/assistant?c=${firstConversation}`);
    await p2.getByText("That chat doesn't exist or isn't yours.").waitFor();
    assert.equal(await p2.getByText("How did ads do this week?", { exact: true }).count(), 1, "only the starter button, not the chat");
    assert.ok(await p2.getByText("Your chats will show up here.").first().isVisible());
    const approve = await p2.request.post(`${BASE}/api/assistant`, { data: { action: "decline", callId: approvedCallId } });
    assert.equal(approve.status(), 404);
    const write = await p2.request.post(`${BASE}/api/assistant`, { data: { action: "message", conversationId: firstConversation, text: "hi" } });
    assert.equal(write.status(), 404);
    const rows = (await state()).assistant_messages.filter((m) => m.conversation_id === firstConversation);
    assert.ok(rows.every((m) => m.user_id === rows[0].user_id), "no rows added by the other user");
  } finally {
    await other.close();
  }
});

test("assistant: stop ends a reply that is taking long", async () => {
  await resetClaude();
  await fetch(`${CLAUDE}/__delay?ms=4000`);
  try {
    await page.goto(`${BASE}/assistant`);
    await ask("Tell me something");
    const stop = page.getByRole("button", { name: "Stop" });
    await stop.waitFor();
    await stop.click();
    await page.getByRole("button", { name: "Send" }).waitFor();
    assert.equal(await composer().isEnabled(), true);
  } finally {
    await resetClaude();
  }
});

test("assistant: delete a chat after confirming", async () => {
  await page.goto(`${BASE}/assistant?c=${firstConversation}`);
  const list = page.getByTestId("conversation-list").first();
  const before = await list.getByRole("listitem").count();
  await list.getByRole("button", { name: "Delete chat: How did ads do this week?" }).click();
  const confirm = page.getByTestId("delete-confirm");
  await confirm.getByRole("button", { name: "Keep" }).click();
  assert.equal(await list.getByRole("listitem").count(), before);
  await list.getByRole("button", { name: "Delete chat: How did ads do this week?" }).click();
  await Promise.all([page.waitForURL(`${BASE}/assistant`), confirm.getByRole("button", { name: "Yes, delete" }).click()]);
  await page.getByRole("heading", { name: "What can I help with?" }).waitFor();
  const s = await state();
  assert.equal(s.assistant_conversations.some((c) => c.id === firstConversation), false);
  assert.equal(s.assistant_messages.some((m) => m.conversation_id === firstConversation), false);
});

test("assistant: spend cap reached shows a plain message and calls nothing", async () => {
  await page.goto(`${BASE}/settings`);
  await page.fill("#cap", "0");
  await Promise.all([page.waitForURL(/saved=1/), page.click("button:text('Save cap')")]);
  await resetClaude();
  try {
    await page.goto(`${BASE}/assistant`);
    await ask("How did ads do this week?");
    const alert = page.getByTestId("chat-error");
    await alert.waitFor();
    assert.match(await alert.innerText(), /Monthly AI spend cap reached/);
    assert.equal((await claudeRequests()).length, 0, "no call reaches the model");
    assert.equal(await composer().inputValue(), "How did ads do this week?", "the message is kept to try again");
    await shots("cap-reached");
  } finally {
    await page.goto(`${BASE}/settings`);
    await page.fill("#cap", "200");
    await Promise.all([page.waitForURL(/saved=1/), page.click("button:text('Save cap')")]);
  }
});
