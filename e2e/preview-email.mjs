// Loopback only. The mock login is ephemeral and has no access to the real Hub.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { start } from "./mock-supabase.mjs";
import { chromium } from "playwright-core";

for (const file of [".env", ".env.local", ".env.development", ".env.development.local"]) {
  if (existsSync(file)) throw new Error("Use a clean demo checkout without " + file);
}
const email = "designer@example.test",
  password = randomBytes(18).toString("base64url");
const mock = await start({ email, password });
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) =>
    /^(path|systemroot|comspec|temp|tmp|userprofile|localappdata|appdata|home|windir|pathext|programfiles|programfiles\(x86\)|programdata|number_of_processors)$/i.test(
      k,
    ),
  ),
);
Object.assign(env, {
  NEXT_PUBLIC_SUPABASE_URL: mock.url,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: mock.anonKey,
  NEXT_TELEMETRY_DISABLED: "1",
  EMAIL_LIVE: "false",
  NODE_ENV: "development",
});
const url = "http://127.0.0.1:3248";
const child = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", "3248"],
  { env, stdio: "inherit" },
);
let browser;
const close = async () => {
  await browser?.close().catch(() => {});
  child.kill();
  await mock.close();
};
process.once("SIGINT", close);
process.once("SIGTERM", close);
child.once("exit", () => {
  void mock.close();
  void browser?.close();
});
try {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw Error("Preview server stopped");
    if (
      await fetch(url + "/login")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await new Promise((r) => setTimeout(r, 300));
  }
  if (child.exitCode !== null) throw Error("Preview unavailable");
  console.log("Local preview only", url + "/email", "Temporary sign-in", email, password);
  browser = await chromium.launch({ channel: "chrome", headless: false, args: ["--start-maximized"] });
  const page = await browser.newPage({ viewport: null });
  await page.goto(url + "/email");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(url + "/email");
  await page.locator("[data-block='photo'] img").waitFor();
  console.log("EMAIL DESIGNER OPEN");
  browser.on("disconnected", () => child.kill());
  page.on("close", () => void close());
} catch (e) {
  await close();
  throw e;
}
