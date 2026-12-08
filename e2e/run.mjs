// `npm run e2e`: builds and starts the app against the mocks on free ports, then runs the browser tests.
// Credentials for the test user are generated here for each run; nothing is hardcoded.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as mockSupabase from "./mock-supabase.mjs";
import * as mockClaude from "./mock-claude.mjs";
import * as mockShopify from "./mock-shopify.mjs";
import * as mockMeta from "./mock-meta.mjs";
import * as mockHiggsfield from "./mock-higgsfield.mjs";
import * as mockSite from "./mock-site.mjs";
import * as mockGoogle from "./mock-google.mjs";
import { AD_ACCOUNT_ID } from "./metrics-fixture.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS_DEFAULT = "/tmp/claude-0/-home-user/e5afe947-3a0a-5c01-a3e5-a87964d6d009/scratchpad/shots";

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

// Run Next's CLI with node directly (not through npx), so the child PID is the real server process and
// killing it leaves nothing behind.
const NEXT_BIN = path.join(root, "node_modules/next/dist/bin/next");

function run(cmd, args, env, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: root, env, stdio: "inherit", ...opts });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(" ")} exited ${code}`))));
  });
}

/** SIGTERM, wait for the exit, then SIGKILL if it is still running after a few seconds. */
function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

const email = `e2e-${crypto.randomBytes(4).toString("hex")}@example.test`;
const password = crypto.randomBytes(12).toString("base64url");
// A second teammate, to check that one user's chats are invisible to another.
const email2 = `e2e-${crypto.randomBytes(4).toString("hex")}@example.test`;
const password2 = crypto.randomBytes(12).toString("base64url");
// The storefront password the main app signs in with when the mock site is put in password mode (per run).
const storefrontPassword = `sf-${crypto.randomBytes(9).toString("base64url")}`;

const supabase = await mockSupabase.start({ email, password, others: [{ email: email2, password: password2 }] });
const claude = await mockClaude.start();
const shopify = await mockShopify.start();
// A store whose app lacks read_orders: abandoned checkouts are refused, sales still work.
const shopifyNoOrders = await mockShopify.start({ deny: ["abandonedCheckouts"], scopes: ["read_reports"] });
// Refund-heavy store: negative sales days (e2e/refunds.test.mjs).
const shopifyRefunds = await mockShopify.start({ variant: "refunds" });
const meta = await mockMeta.start();
// The storefront the SEO audit crawls (plain http on 127.0.0.1, allowed only because SEO_ALLOW_LOCAL=1 below).
const site = await mockSite.start();
const metaDown = await mockMeta.start({ fail: true });
// Search Console (token, sites.get, Search Analytics), for the main app server only.
const google = await mockGoogle.start();
// A throwaway service account key for this run: the app signs its JWT with it; the mock only checks the shape.
const { privateKey: gscKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const gscEnv = {
  GSC_SITE_URL: "sc-domain:harrytaylorgolf.test",
  GSC_CLIENT_EMAIL: "e2e-reader@htg-e2e.iam.gserviceaccount.com",
  GSC_PRIVATE_KEY: gscKey,
  // Test only: never set in Vercel.
  GSC_API_BASE_URL: google.url,
};
const higgsfield = await mockHiggsfield.start({
  key: `e2e-${crypto.randomBytes(4).toString("hex")}`,
  secret: crypto.randomBytes(12).toString("base64url"),
});
// App servers from one build: fully connected, nothing connected, Meta failing, missing scope, refund-heavy store.
const appPort = await freePort();
const appUrl = `http://127.0.0.1:${appPort}`;
const barePort = await freePort();
const bareUrl = `http://127.0.0.1:${barePort}`;
const brokenPort = await freePort();
const brokenUrl = `http://127.0.0.1:${brokenPort}`;
const scopePort = await freePort();
const scopeUrl = `http://127.0.0.1:${scopePort}`;
// The page e2e/auth.test.mjs serves to frame the app, like the Shopify admin (a different site: localhost).
const parentPort = await freePort();
const refundsPort = await freePort();
const refundsUrl = `http://127.0.0.1:${refundsPort}`;

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: supabase.url,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
  ANTHROPIC_API_KEY: "e2e-placeholder-key",
  ANTHROPIC_BASE_URL: claude.url,
  ANTHROPIC_WORKSPACE_ID: "wrkspc_e2e_placeholder",
  NO_PROXY: "127.0.0.1,localhost",
  no_proxy: "127.0.0.1,localhost",
  NEXT_TELEMETRY_DISABLED: "1",
};
// Obviously fake credentials; the mocks only accept these.
const shopifyEnv = {
  SHOPIFY_STORE_DOMAIN: "htg-e2e.myshopify.com",
  SHOPIFY_CLIENT_ID: mockShopify.CLIENT_ID,
  SHOPIFY_CLIENT_SECRET: mockShopify.CLIENT_SECRET,
  SHOPIFY_API_BASE_URL: shopify.url,
};
// Only the main app server has the image generator; the bare one shows the "not connected" state.
const higgsfieldEnv = {
  HIGGSFIELD_API_KEY: higgsfield.key,
  HIGGSFIELD_API_SECRET: higgsfield.secret,
  HIGGSFIELD_API_BASE_URL: higgsfield.url,
};
// Scheduled agent runs: only the main app server has the service role key and the cron secret.
const cronSecret = crypto.randomBytes(18).toString("base64url");
const cronEnv = { SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey, CRON_SECRET: cronSecret };
const metaEnv = (url) => ({ META_ACCESS_TOKEN: mockMeta.ACCESS_TOKEN, META_AD_ACCOUNT_ID: `act_${AD_ACCOUNT_ID}`, META_API_BASE_URL: url });
for (const k of ["SHOPIFY_STORE_DOMAIN", "SHOPIFY_ADMIN_TOKEN", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET", "SHOPIFY_API_BASE_URL", "META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID", "META_API_BASE_URL", "HIGGSFIELD_API_KEY", "HIGGSFIELD_API_SECRET", "HIGGSFIELD_API_BASE_URL", "HIGGSFIELD_AUTH_STYLE", "HIGGSFIELD_IMAGE_ENDPOINT", "HIGGSFIELD_PRICE_USD", "HIGGSFIELD_RESULT_HOSTS", "IMAGE_PROVIDER", "FRAME_ANCESTORS_EXTRA", "SEO_SITE_URL", "SEO_MAX_PAGES", "SEO_ALLOW_LOCAL", "SEO_STEP_SECONDS", "SEO_STOREFRONT_PASSWORD", "GSC_SITE_URL", "GSC_CLIENT_EMAIL", "GSC_PRIVATE_KEY", "GSC_API_BASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET", "VERCEL_PROJECT_PRODUCTION_URL", "INSTAGRAM_CHECK_EVERY_MINUTES"]) {
  delete env[k];
}

const servers = [];
// If the run itself is interrupted (Ctrl+C, a timeout), still take the app servers down with it.
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.once(sig, () => {
    for (const child of servers) if (child.exitCode === null) child.kill("SIGKILL");
    process.exit(130);
  });
}
async function startApp(port, url, extraEnv) {
  const child = spawn(process.execPath, [NEXT_BIN, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: root,
    env: { ...env, ...extraEnv },
    stdio: "inherit",
  });
  servers.push(child);
  for (let i = 0; ; i++) {
    if (child.exitCode !== null) throw new Error(`app on ${port} exited with ${child.exitCode}`);
    try {
      const r = await fetch(`${url}/login`);
      if (r.ok) return;
    } catch {}
    if (i > 60) throw new Error(`app on ${port} did not start`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

let failed = false;
try {
  console.log("e2e: building app against mocks");
  await run(process.execPath, [NEXT_BIN, "build"], env);

  await Promise.all([
    startApp(appPort, appUrl, {
      ...shopifyEnv,
      ...metaEnv(meta.url),
      ...higgsfieldEnv,
      ...cronEnv,
      ...gscEnv,
      // The address on-time publishing (migration 0014) tells Supabase to call; the mock only records it.
      VERCEL_PROJECT_PRODUCTION_URL: "hub.htg-e2e.test",
      FRAME_ANCESTORS_EXTRA: `http://localhost:${parentPort}`,
      // Short steps so the browser has to poll several times; local mode only for the mock site.
      SEO_SITE_URL: site.url,
      SEO_ALLOW_LOCAL: "1",
      SEO_MAX_PAGES: "12",
      SEO_STEP_SECONDS: "2",
      // Ignored while the mock site is open (as for a launched store); used once it is in password mode.
      SEO_STOREFRONT_PASSWORD: storefrontPassword,
    }),
    startApp(barePort, bareUrl, {}),
    startApp(brokenPort, brokenUrl, { ...shopifyEnv, ...metaEnv(metaDown.url) }),
    // Also the "no storefront password set" SEO server (e2e/site-audit-prelaunch.test.mjs): same mock site, no password.
    startApp(scopePort, scopeUrl, {
      ...shopifyEnv,
      SHOPIFY_API_BASE_URL: shopifyNoOrders.url,
      SEO_SITE_URL: site.url,
      SEO_ALLOW_LOCAL: "1",
      SEO_MAX_PAGES: "12",
      SEO_STEP_SECONDS: "2",
    }),
    // Refunds: Shopify only, like the live store when the chart broke.
    startApp(refundsPort, refundsUrl, { ...shopifyEnv, SHOPIFY_API_BASE_URL: shopifyRefunds.url }),
  ]);

  // E2E_FILES="e2e/assistant.test.mjs" runs a subset while working on one area.
  const files = process.env.E2E_FILES?.split(/[ ,]+/).filter(Boolean) ?? ["e2e/app.test.mjs", "e2e/assistant.test.mjs", "e2e/references.test.mjs", "e2e/refunds.test.mjs", "e2e/insights.test.mjs", "e2e/agents.test.mjs", "e2e/auth.test.mjs", "e2e/seo.test.mjs", "e2e/site-audit-prelaunch.test.mjs", "e2e/seo-fix.test.mjs", "e2e/seo-keywords.test.mjs", "e2e/instagram.test.mjs", "e2e/instagram-design.test.mjs", "e2e/instagram-inbox.test.mjs", "e2e/instagram-ai-post.test.mjs", "e2e/planner.test.mjs", "e2e/products.test.mjs"];
  await run("node", ["--test", "--test-concurrency=1", ...files], {
    ...env,
    E2E_BASE_URL: appUrl,
    E2E_EMAIL: email,
    E2E_PASSWORD: password,
    E2E_EMAIL2: email2,
    E2E_PASSWORD2: password2,
    E2E_SUPABASE_URL: supabase.url,
    E2E_CLAUDE_URL: claude.url,
    E2E_BARE_URL: bareUrl,
    E2E_BROKEN_URL: brokenUrl,
    E2E_SCOPE_URL: scopeUrl,
    E2E_REFUNDS_URL: refundsUrl,
    E2E_PARENT_PORT: String(parentPort),
    E2E_SHOPIFY_URL: shopify.url,
    E2E_META_URL: meta.url,
    E2E_HIGGSFIELD_URL: higgsfield.url,
    E2E_CRON_SECRET: cronSecret,
    E2E_SITE_URL: site.url,
    E2E_GOOGLE_URL: google.url,
    E2E_STOREFRONT_PASSWORD: storefrontPassword,
    E2E_SHOTS_DIR: process.env.E2E_SHOTS_DIR ?? SHOTS_DEFAULT,
  });
} catch (e) {
  failed = true;
  console.error(String(e?.message ?? e));
} finally {
  await Promise.all(servers.map(stop));
  await supabase.close();
  await claude.close();
  await shopify.close();
  await shopifyNoOrders.close();
  await shopifyRefunds.close();
  await meta.close();
  await metaDown.close();
  await higgsfield.close();
  await site.close();
  await google.close();
}
process.exit(failed ? 1 : 0);
