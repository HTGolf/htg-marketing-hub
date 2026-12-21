import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

test("HTG funnels, editable layers and Luna proposals", async () => {
  const base = process.env.E2E_BASE_URL;
  const dir = path.join(process.env.E2E_SHOTS_DIR, "funnels");
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch(
    process.env.STUDIO_CHROME ? { executablePath: process.env.STUDIO_CHROME } : { channel: "chrome" },
  );
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const click = (name) => page.getByRole("button", { name, exact: true }).click();
    const campaigns = [
      ["wedges", "Pick your wedge"],
      ["gloves", "The glove rotation"],
      ["greens", "Green to clubhouse"],
    ];
    for (const [slug] of campaigns) {
      await page.goto(base + "/field-guide/" + slug + "?pick=1");
      const choices = page.locator("button[aria-pressed]");
      assert.equal(await choices.nth(1).getAttribute("aria-pressed"), "true");
      await choices.last().click();
      await page.locator("summary").click();
      assert.equal(await choices.last().getAttribute("aria-pressed"), "true");
      await page.screenshot({ path: path.join(dir, slug + "-guide.png"), fullPage: true });
      await page.setViewportSize({ width: 390, height: 680 });
      const hero = await page.locator("main img").boundingBox();
      assert.ok(Math.abs(hero.height - hero.width * 1304 / 1200) < 1, "Keep the full logo and wave on short phones");
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await page.goto(base + "/email");
    await page.fill("#email", process.env.E2E_EMAIL);
    await page.fill("#password", process.env.E2E_PASSWORD);
    await click("Sign in");
    await page.waitForURL(base + "/email");
    page.setDefaultTimeout(10000);
    await page.locator("[data-block='photo'] img").waitFor();
    for (const [slug, name] of campaigns) {
      await click("Browse templates");
      await click("Funnels");
      await click(name);
      await click("Use template");
      await page.locator("[data-block='pick2']").waitFor();
      await click("Preview & send");
      const download = page.waitForEvent("download");
      await click("Download preview");
      const html = fs.readFileSync(await (await download).path(), "utf8");
      fs.writeFileSync(path.join(dir, slug + ".html"), html);
      assert.match(html, new RegExp("field-guide/" + slug + "[?]pick=2"));
      assert.doesNotMatch(html, /<script|src="\/email-assets/);
      const preview = await browser.newPage();
      for (const width of [600, 375]) {
        await preview.setViewportSize({ width, height: 900 });
        await preview.emulateMedia({ colorScheme: width === 600 ? "light" : "dark" });
        await preview.setContent(html);
        assert.equal(
          await preview.evaluate(
            () =>
              document.documentElement.scrollWidth > innerWidth || [...document.images].some((i) => !i.naturalWidth),
          ),
          false,
        );
        await preview.screenshot({ path: path.join(dir, slug + "-" + width + ".png"), fullPage: true });
      }
      await preview.setContent(html.replaceAll(/src="data:[^"]+"/g, 'src=""'));
      assert.ok((await preview.getByRole("link").count()) >= 6);
      await preview.close();
      await click("Back to design");
    }
    await page.locator("[data-block='photo'] img").first().click();
    await click("Design banner");
    const modal = page.getByTestId("banner-editor");
    await modal.getByRole("button", { name: "Glove pack" }).click();
    await page.getByLabel("Banner text").fill("OUR FRESH");
    await click("Saved");
    await page.getByLabel("Project name").fill("Test graphic");
    await click("Save layers");
    await click("Undo layer change");
    await click("Test graphic");
    assert.equal(await page.getByLabel("Banner text").inputValue(), "OUR FRESH");
    await click("Designs");
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(dir, "builder.png") });
    const file = page.waitForEvent("download");
    await click("Download JPG");
    const image = await sharp(await (await file).path()).metadata();
    assert.deepEqual([image.width, image.height], [1200, 1304]);
    await click("Canva");
    await page.route("**/api/email/canva**", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ path: "public/email-assets/logo.png", contentType: "image/png" })
        : route.fulfill({ json: { items: [{ title: "Canva test", id: "sample" }] } }),
    );
    await click("Load Canva designs");
    await click("Import page 1");
    await modal.getByRole("button", { name: "Fill canvas" }).waitFor();
    await click("Layers");
    await modal.getByRole("button", { name: "Canva page" }).waitFor();
    await click("Swap photo");
    await modal.getByRole("button", { name: "Glove on the cart" }).click();
    await modal.getByText("Adjust crop").click();
    await modal.getByLabel("Zoom").fill("1.4");
    await click("Layers");
    await modal.getByRole("button", { name: "Glove on the cart" }).waitFor();
    assert.equal(await modal.getByRole("button", { name: "Canva page" }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await modal.evaluate((d) => d.scrollWidth > d.clientWidth), false);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await click("Close");
    await click("Blocks");
    await click("Build with AI");
    const brief = page.getByLabel("Creative brief", { exact: true });
    await brief.fill("Give me one practice tip for my sand wedge");
    const count = await page.locator("[data-block]").count();
    await click("Generate section");
    await click("Insert section");
    assert.ok((await page.locator("[data-block]").count()) > count);
    await click("Undo");
    assert.equal(await page.locator("[data-block]").count(), count);
    await brief.fill("Write a wedge email");
    await click("Generate email");
    await page.getByRole("button", { name: "Use email" }).waitFor();
    await page.screenshot({ path: path.join(dir, "luna.png") });
    await click("Use email");
    assert.equal(await page.getByLabel("Subject line").inputValue(), "Wedge practice");
    await click("Undo");
    assert.equal(await page.locator("[data-block]").count(), count);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
