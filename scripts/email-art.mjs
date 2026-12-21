// Pre-render the same editable layers for mail clients that don't support canvas.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { chromium } from "playwright-core";

const browser = await chromium.launch(
  process.env.STUDIO_CHROME ? { executablePath: process.env.STUDIO_CHROME } : { channel: "chrome" },
);
try {
  const page = await browser.newPage();
  await page.route("https://art.test/**", (route) => {
    const file = new URL(route.request().url()).pathname;
    if (file === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<style>@font-face{font-family:"Oswald Variable";font-weight:200 700;src:url(/font.woff2)}</style><div id="art"></div>',
      });
    return route.fulfill({
      path:
        file === "/font.woff2"
          ? "node_modules/@fontsource-variable/oswald/files/oswald-latin-wght-normal.woff2"
          : path.join("public", file),
    });
  });
  await page.goto("https://art.test");
  await page.addScriptTag({ path: "node_modules/konva/konva.min.js" });
  for (const [name, file] of [
    ["library", "src/lib/email/photos.ts"],
    ["artwork", "src/components/email/artwork.ts"],
  ]) {
    const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    await page.addScriptTag({
      content:
        "window." +
        name +
        "={};((exports,require)=>{" +
        source +
        "})(" +
        name +
        ",key=>key==='konva'?{default:Konva}:library)",
    });
  }
  const graphics = await page.evaluate(async () => {
    await document.fonts.load('bold 64px "Oswald Variable"');
    const out = {};
    for (const [key, art] of Object.entries(window.artwork.presets)) {
      const stage = new window.Konva.Stage({ container: "art", width: 600, height: art.height });
      const layer = new window.Konva.Layer();
      stage.add(layer);
      layer.add(new window.Konva.Rect({ width: 600, height: art.height, fill: art.background }));
      for (const piece of art.pieces)
        layer.add(window.artwork.pieceNode(piece, piece.src ? await window.artwork.loadPicture(piece.src) : undefined));
      out[key] = stage.toDataURL({ mimeType: "image/jpeg", quality: 0.91, pixelRatio: 2 }).split(",")[1];
      stage.destroy();
    }
    return out;
  });
  for (const [key, data] of Object.entries(graphics))
    fs.writeFileSync("public/email-assets/" + key + ".jpg", Buffer.from(data, "base64"));
} finally {
  await browser.close();
}
