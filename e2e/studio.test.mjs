import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { Input, BufferSource, ALL_FORMATS } from "mediabunny";
const req = createRequire(import.meta.url);
function browserLibrary() {
  try {
    return req("playwright");
  } catch {
    if (process.env.STUDIO_CHROME) return req("playwright-core");
    return createRequire(path.join(execSync("npm root -g").toString().trim(), "noop.js"))("playwright");
  }
}
test("competitor reference to shoot plan and a local video with caption and sound", async () => {
  const browser = await browserLibrary().chromium.launch({ executablePath: process.env.STUDIO_CHROME });
  const page = await browser.newPage({ viewport: { width: 1370, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.setDefaultTimeout(12000);
  const base = process.env.E2E_BASE_URL;
  const btn = (name) => page.getByRole("button", { name, exact: true });
  async function shot(name) {
    if (!process.env.STUDIO_SHOTS) return;
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({ path: path.join(process.env.STUDIO_SHOTS, name + ".png"), fullPage: true });
  }
  try {
    await page.goto(base + "/login");
    await page.fill("#email", process.env.E2E_EMAIL);
    await page.fill("#password", process.env.E2E_PASSWORD);
    await page.click("button:text('Sign in')");
    await page.waitForURL(base + "/");
    await page.goto(base + "/studio/competitors");
    await shot("research");
    await btn("Adapt").first().click();
    await page.fill("[name=views]", "1000");
    await page.fill("[name=likes]", "40");
    await page.fill("[name=comments]", "10");
    await btn("Save observation").click();
    await page.getByText("Saved to team research.").waitFor();
    await page.getByLabel("Filter channel").selectOption("YouTube");
    await page.getByText("5.00%", { exact: true }).waitFor();
    await btn("Create shoot idea").click();
    await page.waitForURL(/items\/[^/]+$/);
    await page.getByRole("link", { name: "Edit video" }).click();
    await page.waitForURL(/studio\?item=/);
    await shot("editor");
    // Generate our own short moving clip with an audible tone.
    await page.route("**/fixture-engine.mjs", (r) =>
      r.fulfill({
        path: path.resolve("node_modules/mediabunny/dist/bundles/mediabunny.min.mjs"),
        contentType: "text/javascript",
      }),
    );
    const fixture = await page.evaluate(async () => {
      const m = await import("/fixture-engine.mjs");
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext("2d");
      const output = new m.Output({ target: new m.BufferTarget(), format: new m.WebMOutputFormat() });
      const v = new m.CanvasSource(canvas, { codec: "vp8", bitrate: 200000 });
      const a = new m.AudioBufferSource({ codec: "opus", bitrate: 64000 });
      output.addVideoTrack(v);
      output.addAudioTrack(a);
      await output.start();
      const buffer = new AudioBuffer({ length: 48000, sampleRate: 48000, numberOfChannels: 1 });
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = 0.25 * Math.sin(i / 20);
      await a.add(buffer);
      for (let i = 0; i < 30; i++) {
        ctx.fillStyle = "#284637";
        ctx.fillRect(0, 0, 320, 180);
        ctx.beginPath();
        ctx.arc(120 + i * 3, 80, 12, 0, 2 * Math.PI);
        ctx.fillStyle = "#fff";
        ctx.fill();
        await v.add(i / 30, 1 / 30);
      }
      await output.finalize();
      return Array.from(new Uint8Array(output.target.buffer));
    });
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: "swing.webm", mimeType: "video/webm", buffer: Buffer.from(fixture) });
    await page.getByLabel("On-screen text").fill("Same bunker, two lies.");
    await page.getByLabel("Timeline playhead").focus();
    await page.keyboard.press("Home");
    for (let k = 0; k < 3; k++) await page.keyboard.press("PageUp");
    await btn("Split at playhead").click();
    await page.getByText("Clip 2 of 2").waitFor();
    await page.getByLabel("Mute", { exact: true }).check();
    await btn("Save locally").click();
    await page.getByText(/source files saved/).waitFor();
    await page.reload();
    await page.getByText("Clip 1 of 2").waitFor();
    await btn("Play").click();
    await btn("Pause").waitFor();
    await btn("Play").waitFor();
    await shot("loaded");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot("phone");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const file = page.waitForEvent("download", { timeout: 45000 });
    await btn("Export video").click();
    const download = await file;
    const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(fs.readFileSync(await download.path())) });
    const video = await input.getPrimaryVideoTrack();
    assert.equal(await video.getDisplayWidth(), 1080);
    assert.equal(await video.getDisplayHeight(), 1920);
    assert.ok(await input.getPrimaryAudioTrack());
    // Check actual decoded audio, including the muted portion after the split.
    const exported = fs.readFileSync(await download.path()).toString("base64");
    const peaks = await page.evaluate(async (encoded) => {
      const buffer = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      const context = new OfflineAudioContext(2, 48000, 48000);
      const audio = await context.decodeAudioData(buffer.buffer);
      const samples = audio.getChannelData(0);
      return [Math.max(...samples.slice(4800, 9600)), Math.max(...samples.slice(28800, 38400))];
    }, exported);
    assert.ok(peaks[0] > 0.05 && peaks[1] < 0.01, JSON.stringify(peaks));
    const duration = await input.computeDuration();
    assert.ok(Math.abs(duration - 1) < 0.1);
    console.log(download.suggestedFilename(), duration);
    input.dispose();
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(errors, (await page.locator("main").innerText()).slice(0, 1400));
    throw e;
  } finally {
    await browser.close();
  }
});
