// `npm run e2e`: builds and starts the app against the mocks on free ports, then runs the browser tests.
// Credentials for the test user are generated here for each run; nothing is hardcoded.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as mockSupabase from "./mock-supabase.mjs";
import * as mockClaude from "./mock-claude.mjs";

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

function run(cmd, args, env, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: root, env, stdio: "inherit", ...opts });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(" ")} exited ${code}`))));
  });
}

const email = `e2e-${crypto.randomBytes(4).toString("hex")}@example.test`;
const password = crypto.randomBytes(12).toString("base64url");

const supabase = await mockSupabase.start({ email, password });
const claude = await mockClaude.start();
const appPort = await freePort();
const appUrl = `http://127.0.0.1:${appPort}`;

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

let server;
let failed = false;
try {
  console.log("e2e: building app against mocks");
  await run("npx", ["next", "build"], env);

  server = spawn("npx", ["next", "start", "-p", String(appPort), "-H", "127.0.0.1"], { cwd: root, env, stdio: "inherit" });
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${appUrl}/login`);
      if (r.ok) break;
    } catch {}
    if (i > 60) throw new Error("app did not start");
    await new Promise((r) => setTimeout(r, 500));
  }

  await run("node", ["--test", "--test-concurrency=1", "e2e/app.test.mjs"], {
    ...env,
    E2E_BASE_URL: appUrl,
    E2E_EMAIL: email,
    E2E_PASSWORD: password,
    E2E_SUPABASE_URL: supabase.url,
    E2E_CLAUDE_URL: claude.url,
    E2E_SHOTS_DIR: process.env.E2E_SHOTS_DIR ?? SHOTS_DEFAULT,
  });
} catch (e) {
  failed = true;
  console.error(String(e?.message ?? e));
} finally {
  if (server) {
    server.kill("SIGTERM");
    // npx spawns a child; make sure the listening process is gone.
    spawn("pkill", ["-f", `next start -p ${appPort}`], { stdio: "ignore" });
  }
  await supabase.close();
  await claude.close();
}
process.exit(failed ? 1 : 0);
