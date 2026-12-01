// Home with refund-heavy Shopify data (e2e/metrics-fixture.mjs shopDayRefunds): days with negative sales must
// stay inside the chart, ticks must read distinctly, and totals and deltas must read correctly.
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

const REFUNDS = process.env.E2E_REFUNDS_URL;
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const SHOTS = path.join(process.env.E2E_SHOTS_DIR ?? "", "hotfix");
// Which side of the fix the screenshots show ("before" when run against the old code).
const TAG = process.env.E2E_SHOT_TAG ?? "after";
for (const [k, v] of Object.entries({ REFUNDS, EMAIL, PASSWORD })) assert.ok(v, `missing env ${k}`);
fs.mkdirSync(SHOTS, { recursive: true });

let browser, page;
before(async () => {
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${REFUNDS}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL(`${REFUNDS}/`), page.click("button:text('Sign in')")]);
});
after(async () => {
  await browser?.close();
});

/** Every drawn mark's box, the plot's box and the card's box, in page coordinates. */
async function chartBoxes() {
  return page.getByTestId("trend").evaluate((card) => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right, height: r.height };
    };
    const plot = card.querySelector("[data-testid=trend-plot]");
    const marks = [...card.querySelectorAll("svg path, svg rect")]
      .filter((el) => !el.closest("clipPath") && el.getAttribute("d") !== "")
      .map((el) => ({ tag: el.tagName, cls: String(el.getAttribute("class") ?? ""), ...box(el) }));
    return { card: box(card), plot: box(plot), marks, ticks: [...card.querySelectorAll("[data-testid=trend-y-tick]")].map((t) => t.textContent.trim()) };
  });
}

for (const [label, size] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
  test(`refunds: the sales chart stays inside its card at ${label}px`, async () => {
    await page.setViewportSize(size);
    await page.goto(`${REFUNDS}/`);
    await page.getByTestId("trend").waitFor();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS, `${TAG}-refunds-home-${label}.png`), fullPage: true });
    await page.getByTestId("trend").screenshot({ path: path.join(SHOTS, `${TAG}-refunds-chart-${label}.png`) });

    const { card, plot, marks, ticks } = await chartBoxes();
    assert.ok(card.height < 700, `chart card is a normal height (${card.height}px)`);
    assert.ok(marks.length >= 3, "the chart drew its lines");
    for (const m of marks) {
      // Geometry, not clipping: every mark's own box is inside the plot (1px slack for rounding).
      assert.ok(m.top >= plot.top - 1 && m.bottom <= plot.bottom + 1, `${m.tag}.${m.cls} spans ${m.top}-${m.bottom}, plot ${plot.top}-${plot.bottom}`);
      assert.ok(m.bottom <= card.bottom, `${m.tag}.${m.cls} stays inside the card`);
    }
    assert.equal(new Set(ticks).size, ticks.length, `tick labels are distinct: ${ticks.join(", ")}`);
    assert.ok(ticks.includes("$0"), `zero is labelled: ${ticks.join(", ")}`);
    assert.ok(ticks.some((t) => t.startsWith("-$")), `negative ticks read like -$30: ${ticks.join(", ")}`);
    assert.ok(ticks.every((t) => /^-?\$\d[\d,.]*k?$/.test(t)), `ticks are money: ${ticks.join(", ")}`);

    // The total sales tile's sparkline stays inside its tile.
    const spark = await page.getByTestId("kpi-total-sales").evaluate((tile) => {
      const t = tile.getBoundingClientRect();
      const paths = [...tile.querySelectorAll("svg path")].map((p) => p.getBoundingClientRect());
      return { top: t.top, bottom: t.bottom, paths: paths.map((p) => ({ top: p.top, bottom: p.bottom })) };
    });
    for (const p of spark.paths) assert.ok(p.top >= spark.top - 1 && p.bottom <= spark.bottom + 1, "sparkline inside its tile");
  });
}

test("refunds: negative total and a $0 base read plainly, never as a coloured change", async () => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${REFUNDS}/`);
  const tile = page.getByTestId("kpi-total-sales");
  assert.equal((await tile.locator("[data-part=value]").innerText()).trim(), "-$30");
  assert.equal(await tile.locator("[data-part=value]").getAttribute("title"), "-$30.00");
  assert.match((await tile.locator("[data-part=delta]").innerText()).replace(/\s+/g, " ").trim(), /^was \$0\b/);
  assert.equal(await tile.locator("[data-part=delta] [data-tone=good], [data-part=delta] [data-tone=bad]").count(), 0);
  assert.match(await tile.innerText(), /0 orders/);
  assert.doesNotMatch(await page.getByTestId("performance").innerText(), /NaN|Infinity|10×\+/);
});
