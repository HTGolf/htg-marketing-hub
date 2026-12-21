import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import path from "node:path";
import fs from "node:fs";

test("Email editor, local CSV preview and safe public routes", async () => {
  const base = process.env.E2E_BASE_URL;
  const dir = path.join(process.env.E2E_SHOTS_DIR, "email");
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch(
    process.env.STUDIO_CHROME ? { executablePath: process.env.STUDIO_CHROME } : { channel: "chrome" },
  );
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const posts = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/email") && r.method() === "POST") posts.push(r.url());
    });
    assert.equal((await page.request.get(base + "/api/cron/email")).status(), 401);
    assert.equal((await page.request.get(base + "/api/email/unsubscribe")).status(), 200);
    await page.goto(base + "/email");
    await page.fill("#email", process.env.E2E_EMAIL);
    await page.fill("#password", process.env.E2E_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(base + "/email");
    page.setDefaultTimeout(8000);
    const click = (name) => page.getByRole("button", { name, exact: true }).click();
    const shot = async (name) => {
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(dir, name + ".png") });
    };
    await page.locator("[data-block='photo'] img").waitFor();
    await shot("designer");
    await click("Design banner");
    await page.getByLabel("Banner text").fill("Make it your round.");
    await page.getByTestId("banner-stage").locator("canvas").first().waitFor();
    await shot("banner");
    const download = page.waitForEvent("download");
    await click("Download JPG");
    await (await download).saveAs(path.join(dir, "banner.jpg"));
    await click("Close");
    await click("Rows");
    await click("Tour red");
    await click("Two photos");
    await page.locator("img[data-photo='1']").click();
    await click("Use HTG glove at address");
    await click("Rows");
    await page.getByLabel("Row name").fill("My photos");
    await click("Save row");
    await page.getByRole("button", { name: "My photos", exact: true }).waitFor();
    await shot("rows");
    await click("Blocks");
    await click("Add text");
    await page.getByLabel("Block text").fill("A fresh start");
    await click("Duplicate block");
    await click("Move up");
    await click("Delete block");
    await click("Undo");
    await click("Redo");
    await click("Browse templates");
    await shot("templates");
    await click("Deals");
    await page.getByLabel("Search templates").fill("percentage");
    await click("Favorite Percentage off");
    await click("Percentage off");
    const use = page.getByRole("button", { name: "Use template", exact: true });
    assert.equal(await use.isDisabled(), true);
    await page.getByLabel("Featured product").selectOption("Wedges");
    assert.match(await page.getByLabel("Offer link").inputValue(), /the-three-wedge-set/);
    await page.getByLabel("Offer", { exact: true }).fill("15% off wedges");
    await page.getByLabel("Discount code (optional)").fill("DEMO15");
    await page.getByLabel("Terms and end date").fill("Demo only · Wedges through July 4, 9 PM PT");
    const offerStyle = await page.getByLabel("Offer", { exact: true }).evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.backgroundColor, style.color, style.boxShadow];
    });
    assert.notEqual(offerStyle[0], offerStyle[1]);
    assert.doesNotMatch(offerStyle[2], /0px (26|14)px inset/);
    await shot("offer");
    await click("Use template");
    await page.locator("[data-block='offer']").getByText("15% off wedges").waitFor();
    await click("Undo");
    await page.locator("[data-block='offer']").waitFor({ state: "detached" });
    await click("Browse templates");
    await click("Favorites");
    await page.getByRole("button", { name: "Percentage off", exact: true }).waitFor();
    await click("Holidays");
    await page.getByLabel("Search templates").fill("father's day");
    await click("Father’s Day");
    await click("Use template");
    await shot("holiday");
    await click("Preview & send");
    const htmlDownload = page.waitForEvent("download");
    await click("Download preview");
    const file = await (await htmlDownload).path();
    const html = fs.readFileSync(file, "utf8");
    assert.match(html, /src="data:image\/jpeg;base64,/);
    assert.doesNotMatch(html, /src="\/email-assets/);
    await click("Back to design");
    await click("Browse templates");
    await page.getByLabel("Search templates").fill("short game tip");
    await click("Short game tip");
    await click("Use template");
    await page.getByLabel("Subject line").fill("Hi {{first_name}}");
    await click("Save locally");
    await click("Preview & send");
    await page.frameLocator("iframe[title='Email preview']").getByText("Know your carry.").waitFor();
    await page.getByText("Hi Alex", { exact: true }).waitFor();
    await shot("review");
    assert.equal(await page.getByRole("button", { name: "Queue campaign" }).isDisabled(), true);
    await click("Back to design");
    await page.setViewportSize({ width: 390, height: 925 });
    await shot("phone");
    await click("New campaign");
    await page.getByLabel("Search templates").fill("Christmas");
    await shot("mobile-library");
    assert.equal(await page.locator("dialog[open]").evaluate((d) => d.scrollWidth > d.clientWidth), false);
    await page.getByLabel("Search templates").fill("custom holiday");
    await click("Custom holiday");
    await page.getByLabel("Holiday name").fill("Opening Day");
    await click("Use template");
    assert.match(await page.getByLabel("Subject line").inputValue(), /Opening Day/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.getByRole("button", { name: "Audience", exact: true }).click();
    await page.getByLabel("Klaviyo CSV").setInputFiles({
      name: "synthetic.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Email,Email Marketing Consent,Email Suppressions,Email List Suppressions\na@example.org,SUBSCRIBED,[],[]\nb@example.org,UNSUBSCRIBED,[],[]",
      ),
    });
    await page.getByText(/1 subscribed · 1 suppressed/).waitFor();
    assert.equal(posts.length, 0);
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.locator("#command-field").fill("studio");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForURL(base + "/studio");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
