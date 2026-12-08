// Minimal in-memory imitation of Supabase (GoTrue + PostgREST) for the HTG Marketing Hub e2e run.
// Implements only what the app sends. Reached through NEXT_PUBLIC_SUPABASE_URL; no app code knows about it.
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const TABLES = [
  "marketing_items",
  "brand_vision",
  "ai_usage",
  "settings",
  "calendar_entries",
  "assistant_conversations",
  "assistant_messages",
  "item_photos",
  "seo_audits",
  "seo_questions",
  "seo_question_results",
  "seo_press_releases",
  "seo_backlinks",
  "ai_suggestions",
  "agent_settings",
  "agent_runs",
  "agent_run_steps",
  "agent_actions",
  "instagram_posts",
  "instagram_post_media",
  "instagram_design_templates",
  "instagram_outbox",
  "seo_fix_changes",
  "seo_fix_ticks",
  "seo_fix_drafts",
  "instagram_scheduler",
];
// Row level security from migration 0003: these rows are visible to and writable by their owner only.
const OWNER_TABLES = new Set(["assistant_conversations", "assistant_messages"]);

// The browser uploads straight to storage with a signed URL, so storage answers cross-origin requests.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, x-upsert, content-type, cache-control, x-supabase-api-version",
};
const b64 = (b) => Buffer.from(b).toString("base64url");

function readSeedBrandVision() {
  const sql = fs.readFileSync(path.join(here, "../supabase/migrations/0001_init.sql"), "utf8");
  const m = sql.match(/\$brief\$([\s\S]*?)\$brief\$/);
  if (!m) throw new Error("brand vision seed not found in migration");
  return m[1];
}

const CHECKS = {
  marketing_items: {
    category: ["Commercial", "TV ad", "Social ad", "Search ad", "Email", "Organic video", "Photo shoot"],
    product_line: ["Wedges", "Junior Sets", "Gloves and Accessories", "HT University", "Brand"],
    status: ["Idea", "Planned", "Shooting", "Editing", "Live"],
  },
  calendar_entries: {
    channel: ["Social ads", "Google and search ads", "TV ads", "Email", "Organic social", "Other promotion"],
    status: ["Planned", "Live", "Done"],
  },
  assistant_messages: {
    role: ["user", "assistant", "tool_result"],
  },
  agent_settings: { schedule: ["off", "daily", "weekly"] },
  agent_runs: {
    trigger: ["manual", "schedule"],
    status: ["queued", "running", "waiting", "done", "skipped", "failed", "budget_reached"],
  },
  agent_run_steps: { role: ["task", "assistant", "tool_result", "note"] },
  agent_actions: { status: ["pending", "approved", "failed", "dismissed"] },
  instagram_posts: {
    format: ["feed", "carousel", "reel"],
    crop_ratio: ["1:1", "4:5", "1.91:1"],
    status: ["draft", "scheduled", "publishing", "published", "failed"],
  },
  instagram_post_media: { kind: ["image", "video"], source: ["upload", "item_photo"] },
  instagram_design_templates: { crop_ratio: ["1:1", "4:5", "1.91:1"] },
  instagram_outbox: { kind: ["dm", "comment_reply", "comment_hide", "comment_unhide"], status: ["sending", "sent", "failed"] },
  seo_fix_changes: {
    action: ["apply", "undo"],
    resource_type: ["product", "collection", "page", "article"],
    field: ["seo_title", "seo_description", "image_alt"],
    status: ["applying", "applied", "failed"],
  },
  seo_fix_drafts: { field: ["seo_title", "seo_description", "image_alt"], resource_type: ["product", "collection", "page", "article"] },
  item_photos: {
    tag: ["Look and feel", "Location", "Talent and wardrobe", "Product", "Shot idea"],
    source: ["upload", "generated"],
    status: ["ready", "generating", "failed"],
  },
  seo_audits: { status: ["running", "done", "failed"] },
  seo_press_releases: { status: ["draft", "submitted", "published"] },
  seo_backlinks: {
    dofollow: ["yes", "no", "unknown"],
    check_status: ["unchecked", "live", "no_link", "gone", "error", "refused"],
  },
  seo_question_results: { engine: ["ChatGPT", "Google AI Overviews", "Gemini", "Perplexity", "Claude", "Copilot", "Other"] },
};
// Storage (migration 0004): one private bucket, signed-in users only, 8 MB, jpg/png/webp.
const BUCKETS = {
  "item-photos": { limit: 8 * 1024 * 1024, types: ["image/jpeg", "image/png", "image/webp"] },
  // Migration 0008: originals and rendered JPEGs for Instagram, 15 MB.
  "instagram-media": { limit: 15 * 1024 * 1024, types: ["image/jpeg", "image/png", "image/webp"] },
};
const CALL_STATUSES = [null, "auto", "pending", "approved", "declined", "skipped", "failed"];

/** `others` adds more sign-in accounts ({ email, password }), e.g. a second teammate. */
export function start({ port = 0, email, password, others = [], jwtSecret = crypto.randomBytes(32).toString("hex") } = {}) {
  if (!email || !password) throw new Error("mock-supabase needs email and password");
  const users = [{ email, password }, ...others].map((u) => ({ id: crypto.randomUUID(), email: u.email, password: u.password }));
  const userId = users[0].id;
  const userById = (id) => users.find((u) => u.id === id);
  const now = () => new Date().toISOString();
  let messageSeq = 0;
  let stepSeq = 0;

  const db = {
    marketing_items: [],
    brand_vision: [{ id: true, content: readSeedBrandVision(), updated_at: now() }],
    ai_usage: [],
    settings: [{ id: true, monthly_cap_usd: 200 }],
    calendar_entries: [],
    assistant_conversations: [],
    assistant_messages: [],
    item_photos: [],
    seo_audits: [],
    seo_questions: [],
    seo_question_results: [],
    seo_press_releases: [],
    seo_backlinks: [],
    ai_suggestions: [],
    agent_settings: [],
    agent_runs: [],
    agent_run_steps: [],
    agent_actions: [],
    instagram_posts: [],
    instagram_post_media: [],
    instagram_outbox: [],
    instagram_design_templates: [],
    seo_fix_changes: [],
    seo_fix_ticks: [],
    seo_fix_drafts: [],
    instagram_scheduler: [],
    // Migration 0014: the pg_cron job the hub turns on through instagram_scheduler_enable (test view of cron.job + vault).
    cron_jobs: [],
  };
  // Storage objects: "bucket/path" -> { bytes, type, owner }.
  const objects = new Map();
  // Signed tokens: token -> { kind: "upload" | "read", key, exp }.
  const storageTokens = new Map();
  // Tables a test has made "missing" (as if their migration had not been run).
  const missingTables = new Set();
  // REST requests and whether they came with the service role key (for the cron tests).
  const serviceLog = [];
  // Sessions and refresh tokens behave like GoTrue: every refresh rotates the token; reusing a rotated token is
  // accepted only within a short reuse window (it returns the session's current token), after that the whole
  // session is revoked. Sign-out revokes the caller's session (scope=local) or all of the user's (global).
  const sessions = new Map(); // session id -> { userId, active }
  const refreshTokens = new Map(); // token -> { sessionId, revokedAt: ms | null }
  const authCfg = { accessTtl: 3600, reuseWindowMs: 10_000, failRefresh: 0, failStatus: 503 };
  const authLog = []; // { kind, at, status }
  const pkceCodes = new Map();
  const otpHashes = new Map(); // token_hash -> type

  const userObj = (user = users[0]) => ({
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: "2026-01-01T00:00:00Z",
    phone: "",
    confirmed_at: "2026-01-01T00:00:00Z",
    last_sign_in_at: now(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    identities: [],
    created_at: "2026-01-01T00:00:00Z",
    updated_at: now(),
  });

  function sign(payload) {
    const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const body = b64(JSON.stringify(payload));
    const sig = crypto.createHmac("sha256", jwtSecret).update(`${head}.${body}`).digest("base64url");
    return `${head}.${body}.${sig}`;
  }
  function verify(token) {
    const [h, p, s] = String(token).split(".");
    if (!h || !p || !s) return null;
    const expect = crypto.createHmac("sha256", jwtSecret).update(`${h}.${p}`).digest("base64url");
    if (s.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expect))) return null;
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    if (claims.exp < Date.now() / 1000) return null;
    return claims;
  }
  function newSession(user = users[0], sessionId = null, keepRefresh = null) {
    const iat = Math.floor(Date.now() / 1000);
    const expiresIn = authCfg.accessTtl;
    if (!sessionId) {
      sessionId = crypto.randomUUID();
      sessions.set(sessionId, { userId: user.id, active: true });
    }
    const access = sign({
      iss: "mock-supabase/auth/v1",
      aud: "authenticated",
      sub: user.id,
      email: user.email,
      role: "authenticated",
      aal: "aal1",
      amr: [{ method: "password", timestamp: iat }],
      session_id: sessionId,
      iat,
      exp: iat + expiresIn,
    });
    const refresh = keepRefresh ?? crypto.randomBytes(9).toString("base64url");
    if (!keepRefresh) refreshTokens.set(refresh, { sessionId, revokedAt: null });
    return {
      access_token: access,
      token_type: "bearer",
      expires_in: expiresIn,
      expires_at: iat + expiresIn,
      refresh_token: refresh,
      user: userObj(user),
    };
  }

  // ------------------------------------------------------------------ helpers
  const send = (res, status, body, headers = {}) => {
    const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(text);
  };
  const authError = (res, status, code, msg) => send(res, status, { code: status, error_code: code, msg });
  const readBody = (req) =>
    new Promise((resolve) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString();
        try {
          resolve(raw ? JSON.parse(raw) : {});
        } catch {
          resolve({});
        }
      });
    });
  const bearerClaims = (req) => {
    const h = req.headers.authorization ?? "";
    return h.startsWith("Bearer ") ? verify(h.slice(7)) : null;
  };

  // ------------------------------------------------------------------ GoTrue
  async function handleAuth(req, res, url, sub) {
    const method = req.method;
    if (sub === "token" && method === "POST") {
      const grant = url.searchParams.get("grant_type");
      const body = await readBody(req);
      if (grant === "password") {
        authLog.push({ kind: "password", at: Date.now(), status: 200 });
        const user = users.find((u) => u.email.toLowerCase() === String(body.email ?? "").toLowerCase());
        if (!user || body.password !== user.password) {
          return authError(res, 400, "invalid_credentials", "Invalid login credentials");
        }
        return send(res, 200, newSession(user));
      }
      if (grant === "refresh_token") {
        if (authCfg.failRefresh > 0) {
          authCfg.failRefresh--;
          authLog.push({ kind: "refresh", at: Date.now(), status: authCfg.failStatus });
          return authError(res, authCfg.failStatus, "unexpected_failure", "Service unavailable");
        }
        const rt = refreshTokens.get(body.refresh_token);
        const sess = rt && sessions.get(rt.sessionId);
        if (!rt || !sess?.active) {
          authLog.push({ kind: "refresh", at: Date.now(), status: 400 });
          return authError(res, 400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
        }
        if (rt.revokedAt != null && Date.now() - rt.revokedAt > authCfg.reuseWindowMs) {
          // Reuse outside the window: treat as stolen and end the whole session.
          sess.active = false;
          authLog.push({ kind: "refresh-reuse", at: Date.now(), status: 400 });
          return authError(res, 400, "refresh_token_already_used", "Invalid Refresh Token: Already Used");
        }
        if (rt.revokedAt != null) {
          // Reuse inside the window (parallel requests with the same token): like GoTrue, hand back the session's
          // current refresh token so every response converges on it.
          const active = [...refreshTokens].find(([, r]) => r.sessionId === rt.sessionId && r.revokedAt == null)?.[0];
          authLog.push({ kind: "refresh-reused-in-window", at: Date.now(), status: 200 });
          return send(res, 200, newSession(userById(sess.userId), rt.sessionId, active ?? null));
        }
        rt.revokedAt = Date.now();
        authLog.push({ kind: "refresh", at: Date.now(), status: 200 });
        return send(res, 200, newSession(userById(sess.userId), rt.sessionId));
      }
      if (grant === "pkce") {
        if (!pkceCodes.has(body.auth_code)) return authError(res, 400, "flow_state_not_found", "invalid flow state");
        pkceCodes.delete(body.auth_code);
        return send(res, 200, newSession());
      }
      return authError(res, 400, "unsupported_grant_type", "unsupported grant type");
    }
    if (sub === "user" && method === "GET") {
      const claims = bearerClaims(req);
      authLog.push({ kind: "user", at: Date.now(), status: claims ? 200 : 401 });
      if (claims?.session_id && sessions.get(claims.session_id)?.active === false) {
        return authError(res, 403, "session_not_found", "Session from session_id claim in JWT does not exist");
      }
      const user = claims && userById(claims.sub);
      return user ? send(res, 200, userObj(user)) : authError(res, 401, "bad_jwt", "invalid JWT");
    }
    if (sub === "user" && method === "PUT") {
      const claims = bearerClaims(req);
      const user = claims && userById(claims.sub);
      if (!user) return authError(res, 401, "bad_jwt", "invalid JWT");
      const body = await readBody(req);
      if (typeof body.password === "string") {
        if (body.password.length < 6) return authError(res, 422, "weak_password", "Password should be at least 6 characters.");
        user.password = body.password;
      }
      return send(res, 200, userObj(user));
    }
    if (sub === "logout" && method === "POST") {
      const claims = bearerClaims(req);
      const scope = url.searchParams.get("scope") ?? "global";
      authLog.push({ kind: `logout-${scope}`, at: Date.now(), status: 204 });
      if (claims) {
        for (const [id, sess] of sessions) {
          if (scope === "global" ? sess.userId === claims.sub : scope === "others" ? sess.userId === claims.sub && id !== claims.session_id : id === claims.session_id) {
            sess.active = false;
          }
        }
      }
      return send(res, 204);
    }
    if (sub === "recover" && method === "POST") return send(res, 200, {});
    if (sub === "verify" && method === "POST") {
      const body = await readBody(req);
      if (!otpHashes.has(body.token_hash)) return authError(res, 403, "otp_expired", "Email link is invalid or has expired");
      otpHashes.delete(body.token_hash);
      return send(res, 200, newSession());
    }
    return authError(res, 404, "not_found", `no auth route ${method} ${sub}`);
  }

  // ------------------------------------------------------------------ PostgREST
  const pgError = (res, status, code, message) => send(res, status, { code, message, details: null, hint: null });
  const isNum = (v) => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v)));
  const cmp = (a, b) => {
    if (a == null || b == null) return a == null ? (b == null ? 0 : -1) : 1;
    if (typeof a === "number" || (isNum(a) && isNum(b) && typeof a !== "boolean")) return Number(a) - Number(b);
    return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  };
  function matcher(searchParams) {
    const reserved = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
    const preds = [];
    for (const [col, expr] of searchParams.entries()) {
      if (reserved.has(col)) continue;
      // "not.is.null" and the like: the inner operator, negated.
      const negate = expr.startsWith("not.");
      const inner = negate ? expr.slice(4) : expr;
      const dot = inner.indexOf(".");
      const op = inner.slice(0, dot);
      const val = inner.slice(dot + 1);
      const eq = (row) => String(row[col]) === val;
      const table = {
        eq,
        neq: (row) => !eq(row),
        gt: (row) => row[col] != null && cmp(row[col], val) > 0,
        gte: (row) => row[col] != null && cmp(row[col], val) >= 0,
        lt: (row) => row[col] != null && cmp(row[col], val) < 0,
        lte: (row) => row[col] != null && cmp(row[col], val) <= 0,
        is: (row) => (val === "null" ? row[col] == null : String(row[col]) === val),
        in: (row) => val.replace(/^\(|\)$/g, "").split(",").includes(String(row[col])),
      };
      if (!table[op]) throw new Error(`unsupported operator ${op}`);
      preds.push(negate ? (row) => !table[op](row) : table[op]);
    }
    return (row) => preds.every((p) => p(row));
  }
  const project = (rows, select) => {
    if (!select || select === "*") return rows;
    const cols = select.split(",").map((c) => c.trim());
    return rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
  };
  function defaults(table, row, claims) {
    const t = now();
    if (table === "marketing_items") {
      return {
        id: crypto.randomUUID(), status: "Idea", idea: "", shoot_date: null, shoot_location: null, deliverables: null,
        concept: null, locations: null, shot_list: null, brand_check: null, brief: null, created_by: claims.sub,
        created_at: t, updated_at: t, ...row,
      };
    }
    if (table === "ai_usage") {
      return {
        id: crypto.randomUUID(), item_id: null, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0,
        cache_write_tokens: 0, cost_usd: 0, created_at: t, ...row,
      };
    }
    if (table === "calendar_entries") {
      return {
        id: crypto.randomUUID(), end_date: null, status: "Planned", notes: null, item_id: null,
        created_by: claims.sub, created_at: t, updated_at: t, ...row,
      };
    }
    if (table === "assistant_conversations") {
      return { id: crypto.randomUUID(), user_id: claims.sub, title: "New chat", created_at: t, updated_at: t, ...row };
    }
    if (table === "assistant_messages") {
      return {
        id: crypto.randomUUID(), user_id: claims.sub, content: null, tool_use_id: null, tool_name: null, tool_input: null,
        status: null, summary: null, decided_at: null, created_at: t, ...row, seq: ++messageSeq,
      };
    }
    if (table === "item_photos") {
      return {
        id: crypto.randomUUID(), caption: "", tag: "Look and feel", source: "upload", status: "ready", storage_path: null,
        prompt: null, provider: null, provider_job_id: null, usage_id: null, error: null, width: null, height: null,
        created_by: claims.sub, created_at: t, updated_at: t, ...row,
      };
    }
    if (table === "seo_audits") {
      return {
        id: crypto.randomUUID(), status: "running", phase: null, pages_done: 0, pages_planned: 0, score: null, summary: null,
        issues: null, pages: null, site: null, state: null, error: null, version: 0, lease_until: null, created_by: claims.sub,
        started_at: t, finished_at: null, updated_at: t, ...row,
      };
    }
    if (table === "seo_questions") return { id: crypto.randomUUID(), created_by: claims.sub, created_at: t, ...row };
    if (table === "seo_question_results") return { id: crypto.randomUUID(), notes: "", created_by: claims.sub, created_at: t, ...row };
    if (table === "seo_press_releases") {
      return {
        id: crypto.randomUUID(), item_id: null, topic: "", headline: "", subheadline: "", dateline: "", body: "", boilerplate: "",
        contact: "", anchors: [], keywords: [], status: "draft", submitted_on: null, cost_usd: null, package_name: "",
        report_url: "", drafted_at: null, created_by: claims.sub, created_at: t, updated_at: t, ...row,
      };
    }
    if (table === "seo_backlinks") {
      return {
        id: crypto.randomUUID(), outlet: "", found_on: null, dofollow: "unknown", check_status: "unchecked", check_rel: null,
        check_detail: null, checked_at: null, created_by: claims.sub, created_at: t, ...row,
      };
    }
    if (table === "ai_suggestions") {
      return {
        id: crypto.randomUUID(), suggestions: [], note: null, usage_id: null, created_by: claims.sub, created_by_name: null,
        created_at: t, ...row,
      };
    }
    if (table === "agent_settings") {
      return {
        enabled: true, schedule: "off", weekday: null, monthly_budget_usd: 5, schedule_set_at: t, updated_by: null, updated_at: t, ...row,
      };
    }
    if (table === "agent_runs") {
      return {
        id: crypto.randomUUID(), status: "queued", item_id: null, input_hash: null, input: null, step_count: 0, tokens_used: 0,
        cost_usd: 0, report: null, note: null, model: null, version: 0, lease_until: null, created_by: null,
        created_by_name: null, created_at: t, started_at: null, finished_at: null, updated_at: t, ...row,
      };
    }
    if (table === "agent_run_steps") {
      return {
        id: crypto.randomUUID(), content: null, tool_use_id: null, tool_name: null, tool_input: null, label: null,
        is_error: false, created_at: t, ...row, seq: ++stepSeq,
      };
    }
    if (table === "agent_actions") {
      return {
        id: crypto.randomUUID(), status: "pending", result: null, decided_by: null, decided_by_name: null, decided_at: null,
        created_at: t, ...row,
      };
    }
    if (table === "instagram_posts") {
      return {
        id: crypto.randomUUID(), format: "feed", caption: "", crop_ratio: "4:5", item_id: null, status: "draft", scheduled_at: null,
        scheduled_by: null, scheduled_by_name: null, approved_hash: null, publishing_started_at: null, publish_requested_at: null,
        container_id: null, ig_media_id: null, permalink: null, published_at: null, published_via: null, published_by: null,
        published_by_name: null, error: null, created_by: claims.sub, created_by_name: null, created_at: t, updated_at: t, ...row,
      };
    }
    if (table === "instagram_post_media") {
      return {
        id: crypto.randomUUID(), position: 0, kind: "image", source: "upload", source_photo_id: null, crop: null, final_path: null,
        final_key: null, ig_container_id: null, design: null, created_by: claims.sub, created_at: t, ...row,
      };
    }
    if (table === "instagram_design_templates") {
      return { id: crypto.randomUUID(), crop_ratio: "4:5", created_by: claims.sub, created_by_name: null, created_at: t, updated_at: t, ...row };
    }
    if (table === "instagram_outbox") {
      return {
        id: crypto.randomUUID(), text: null, sent_by: claims.sub, sent_by_name: null, status: "sending", error: null, external_id: null,
        created_at: t, updated_at: t, ...row,
      };
    }
    if (table === "seo_fix_changes") {
      return {
        id: crypto.randomUUID(), action: "apply", undo_of: null, resource_title: null, image_id: null, old_value: "", new_value: "",
        status: "applying", error: null, applied_by: claims.sub, applied_by_name: null, undone_at: null, undone_by_name: null,
        created_at: t, updated_at: t, ...row,
      };
    }
    if (table === "seo_fix_ticks") return { id: crypto.randomUUID(), ticked_by: claims.sub, ticked_by_name: null, ticked_at: t, ...row };
    if (table === "seo_fix_drafts") return { id: crypto.randomUUID(), usage_id: null, created_by: claims.sub, created_by_name: null, created_at: t, ...row };
    if (table === "instagram_scheduler") {
      return { id: 1, enabled: false, every_minutes: null, enabled_by_name: null, enabled_at: null, last_check_at: null, last_result: null, updated_at: t, ...row };
    }
    if (table === "brand_vision") return { id: true, updated_at: t, ...row };
    return { id: true, monthly_cap_usd: 200, ...row };
  }
  function validate(table, row) {
    const checks = CHECKS[table] ?? {};
    for (const [col, allowed] of Object.entries(checks)) {
      if (!allowed.includes(row[col])) return `new row for relation "${table}" violates check constraint "${table}_${col}_check"`;
    }
    if (table === "marketing_items" && !row.title) return 'null value in column "title" violates not-null constraint';
    if (table === "calendar_entries") {
      if (!row.title) return 'null value in column "title" violates not-null constraint';
      if (!row.start_date) return 'null value in column "start_date" violates not-null constraint';
      if (row.end_date != null && row.end_date < row.start_date) {
        return 'new row for relation "calendar_entries" violates check constraint "calendar_entries_check"';
      }
    }
    if (table === "item_photos") {
      if (!db.marketing_items.some((i) => i.id === row.item_id)) {
        return 'insert or update on table "item_photos" violates foreign key constraint "item_photos_item_id_fkey"';
      }
      if (row.status === "ready" && !row.storage_path) return 'new row for relation "item_photos" violates check constraint';
      if (row.source !== "generated" && row.prompt != null) return 'new row for relation "item_photos" violates check constraint';
      if (String(row.caption ?? "").length > 300) return 'new row for relation "item_photos" violates check constraint';
    }
    if (table === "agent_settings" && !["ideas", "ads", "content", "seo"].includes(row.agent_id)) {
      return 'new row for relation "agent_settings" violates check constraint "agent_settings_agent_id_check"';
    }
    if (table === "agent_settings" && row.schedule === "weekly" && (row.weekday == null || row.weekday < 0 || row.weekday > 6)) {
      return 'new row for relation "agent_settings" violates check constraint "agent_settings_check"';
    }
    if ((table === "agent_run_steps" || table === "agent_actions") && !db.agent_runs.some((r) => r.id === row.run_id)) {
      return `insert or update on table "${table}" violates foreign key constraint "${table}_run_id_fkey"`;
    }
    if (table === "instagram_posts") {
      if ([...String(row.caption ?? "")].length > 2200) return 'new row for relation "instagram_posts" violates check constraint';
      if (row.status === "scheduled" && (!row.scheduled_at || !row.approved_hash)) {
        return 'new row for relation "instagram_posts" violates check constraint "instagram_posts_check"';
      }
      if (row.item_id != null && !db.marketing_items.some((i) => i.id === row.item_id)) {
        return 'insert or update on table "instagram_posts" violates foreign key constraint "instagram_posts_item_id_fkey"';
      }
    }
    if (table === "instagram_post_media") {
      if (!db.instagram_posts.some((p) => p.id === row.post_id)) {
        return 'insert or update on table "instagram_post_media" violates foreign key constraint "instagram_post_media_post_id_fkey"';
      }
      if (!row.source_path || !(row.width > 0) || !(row.height > 0)) return 'new row for relation "instagram_post_media" violates check constraint';
    }
    if (table === "instagram_outbox") {
      if (!row.target_id || !row.idempotency_key) return 'null value in column "target_id" violates not-null constraint';
      if (row.text != null && [...String(row.text)].length > 2200) return 'new row for relation "instagram_outbox" violates check constraint';
    }
    if (table === "seo_fix_changes" && (!row.idempotency_key || !row.site_url || !row.page_url || !row.resource_id)) {
      return 'null value in column "idempotency_key" violates not-null constraint';
    }
    if (table === "seo_fix_drafts" && (!row.draft || !row.source_hash)) return 'null value in column "draft" violates not-null constraint';
    if (table === "agent_runs" && !row.task) return 'null value in column "task" violates not-null constraint';
    if (table === "brand_vision" && !row.content) return 'null value in column "content" violates not-null constraint';
    if (table === "seo_audits" && !row.site_url) return 'null value in column "site_url" violates not-null constraint';
    if (table === "seo_backlinks" && !db.seo_press_releases.some((r) => r.id === row.press_id)) {
      return 'insert or update on table "seo_backlinks" violates foreign key constraint "seo_backlinks_press_id_fkey"';
    }
    if (table === "seo_question_results" && !db.seo_questions.some((r) => r.id === row.question_id)) {
      return 'insert or update on table "seo_question_results" violates foreign key constraint';
    }
    if (table === "seo_questions" && !String(row.question ?? "").trim()) return 'new row for relation "seo_questions" violates check constraint';
    if (table === "assistant_messages") {
      if (!row.conversation_id) return 'null value in column "conversation_id" violates not-null constraint';
      if (!CALL_STATUSES.includes(row.status ?? null)) return 'new row for relation "assistant_messages" violates check constraint';
      if ((row.role === "tool_result") !== Boolean(row.tool_use_id && row.status)) {
        return 'new row for relation "assistant_messages" violates check constraint "assistant_messages_check"';
      }
    }
    return null;
  }

  async function handleRest(req, res, url, table) {
    const claims = bearerClaims(req);
    // The service role (the cron) bypasses row level security, like Supabase's service_role key.
    const service = claims?.role === "service_role";
    if (!claims || (claims.role !== "authenticated" && !service)) {
      return pgError(res, 401, "42501", "permission denied for table " + table);
    }
    serviceLog.push({ table, method: req.method, service });
    // Migration 0014's functions: service role only (EXECUTE is revoked from authenticated and anon).
    if (table.startsWith("rpc/")) {
      const fn = table.slice(4);
      if (!["instagram_scheduler_enable", "instagram_scheduler_disable", "instagram_scheduler_status"].includes(fn) || missingTables.has("instagram_scheduler")) {
        return pgError(res, 404, "PGRST202", `Could not find the function public.${fn} in the schema cache`);
      }
      if (!service) return pgError(res, 403, "42501", `permission denied for function ${fn}`);
      const args = req.method === "POST" ? await readBody(req) : {};
      if (fn === "instagram_scheduler_enable") {
        const url = String(args.p_url ?? "").replace(/\/+$/, "");
        if (!/^https:\/\/[A-Za-z0-9.-]+(:[0-9]+)?$/.test(url)) return pgError(res, 400, "P0001", "The hub address must be https://your-domain with no path.");
        if (String(args.p_secret ?? "").length < 16) return pgError(res, 400, "P0001", "CRON_SECRET must be at least 16 characters.");
        const every = Number(args.p_every_minutes ?? 1);
        db.cron_jobs = [{ jobname: "htg-instagram-publisher", schedule: every === 1 ? "* * * * *" : `*/${every} * * * *`, active: true, url: `${url}/api/cron/instagram`, secret: args.p_secret }];
        return send(res, 200, { ok: true, schedule: db.cron_jobs[0].schedule });
      }
      if (fn === "instagram_scheduler_disable") {
        db.cron_jobs = [];
        return send(res, 200, { ok: true });
      }
      const job = db.cron_jobs[0];
      return send(res, 200, { job: Boolean(job), active: Boolean(job?.active), schedule: job?.schedule ?? null });
    }
    if (missingTables.has(table)) {
      return pgError(res, 404, "PGRST205", `Could not find the table 'public.${table}' in the schema cache`);
    }
    if (!TABLES.includes(table)) return pgError(res, 404, "42P01", `relation "public.${table}" does not exist`);
    // RLS for owner-only tables: other users' rows simply don't exist for this request.
    const owned = (row) => service || !OWNER_TABLES.has(table) || row.user_id === claims.sub;
    const rlsViolation = (row) => {
      if (service || !OWNER_TABLES.has(table)) return false;
      if (row.user_id !== claims.sub) return true;
      if (table === "assistant_messages") {
        return !db.assistant_conversations.some((c) => c.id === row.conversation_id && c.user_id === claims.sub);
      }
      return false;
    };
    const rlsError = () => pgError(res, 403, "42501", `new row violates row-level security policy for table "${table}"`);
    const rows = db[table];
    const prefer = String(req.headers.prefer ?? "");
    const wantsRep = /return=representation/.test(prefer);
    const accept = String(req.headers.accept ?? "");
    const single = accept.includes("vnd.pgrst.object+json");
    const select = url.searchParams.get("select");
    const json = (status, list) => {
      if (single) {
        if (list.length !== 1) {
          return pgError(res, 406, "PGRST116", "JSON object requested, multiple (or no) rows returned");
        }
        return send(res, status, list[0], { "Content-Type": "application/vnd.pgrst.object+json" });
      }
      return send(res, status, list);
    };
    let where;
    try {
      where = matcher(url.searchParams);
    } catch (e) {
      return pgError(res, 400, "PGRST100", e.message);
    }

    if (req.method === "GET") {
      let out = rows.filter(owned).filter(where);
      const order = url.searchParams.get("order");
      if (order) {
        const keys = order.split(",").map((o) => {
          const [col, dir = "asc"] = o.split(".");
          return { col, sign: dir === "desc" ? -1 : 1 };
        });
        out = [...out].sort((a, b) => {
          for (const k of keys) {
            const c = cmp(a[k.col], b[k.col]) * k.sign;
            if (c) return c;
          }
          return 0;
        });
      }
      const off = Number(url.searchParams.get("offset") ?? 0);
      const lim = url.searchParams.get("limit");
      out = out.slice(off, lim ? off + Number(lim) : undefined);
      return json(200, project(out, select));
    }

    if (req.method === "POST") {
      const body = await readBody(req);
      const incoming = Array.isArray(body) ? body : [body];
      const merge = /resolution=merge-duplicates/.test(prefer);
      const out = [];
      for (const raw of incoming) {
        const singleton = table === "brand_vision" || table === "settings";
        // Upserts with ?on_conflict=a,b match on those columns (the unique key), like PostgREST.
        const conflict = url.searchParams.get("on_conflict")?.split(",").map((c) => c.trim());
        const existing = singleton ? rows[0] : conflict ? (rows.find((r) => conflict.every((c) => String(r[c]) === String(raw[c]))) ?? null) : null;
        if (existing && merge) {
          const next = { ...existing, ...raw };
          if (table === "brand_vision") next.updated_at = now();
          const err = validate(table, next);
          if (err) return pgError(res, 400, "23514", err);
          Object.assign(existing, next);
          out.push(existing);
          continue;
        }
        if (existing) return pgError(res, 409, "23505", `duplicate key value violates unique constraint "${table}_pkey"`);
        // Migration 0009: the idempotency key is unique.
        if (table === "instagram_outbox" && rows.some((r) => r.idempotency_key === raw.idempotency_key)) {
          return pgError(res, 409, "23505", 'duplicate key value violates unique constraint "instagram_outbox_idempotency_key_idx"');
        }
        // Migration 0010: unique keys of the SEO fix tables.
        const unique = { seo_fix_changes: ["idempotency_key"], seo_fix_ticks: ["site_url", "issue_code", "page_url"], seo_fix_drafts: ["resource_id", "field"] }[table];
        if (unique && rows.some((r) => unique.every((c) => String(r[c]) === String(raw[c])))) {
          return pgError(res, 409, "23505", `duplicate key value violates unique constraint "${table}_unique_idx"`);
        }
        const row = defaults(table, raw, claims);
        const err = validate(table, row);
        if (err) return pgError(res, 400, "23514", err);
        if (rlsViolation(row)) return rlsError();
        rows.push(row);
        out.push(row);
      }
      if (!wantsRep) return send(res, 201);
      return json(201, project(out, select));
    }

    if (req.method === "PATCH") {
      const patch = await readBody(req);
      const hit = rows.filter(owned).filter(where);
      for (const row of hit) {
        const next = { ...row, ...patch };
        const err = validate(table, next);
        if (err) return pgError(res, 400, "23514", err);
        if (rlsViolation(next)) return rlsError();
      }
      for (const row of hit) {
        Object.assign(row, patch);
        if (["marketing_items", "brand_vision", "calendar_entries", "assistant_conversations", "item_photos", "seo_audits", "seo_press_releases", "agent_settings"].includes(table)) {
          row.updated_at = now();
        }
      }
      if (!wantsRep) return send(res, 204);
      return json(200, project(hit, select));
    }

    if (req.method === "DELETE") {
      const hit = rows.filter(owned).filter(where);
      db[table] = rows.filter((r) => !hit.includes(r));
      if (table === "assistant_conversations") {
        const gone = new Set(hit.map((r) => r.id));
        db.assistant_messages = db.assistant_messages.filter((m) => !gone.has(m.conversation_id));
      }
      if (table === "marketing_items") {
        const gone = new Set(hit.map((r) => r.id));
        db.item_photos = db.item_photos.filter((p) => !gone.has(p.item_id));
        for (const r of db.agent_runs) if (gone.has(r.item_id)) r.item_id = null;
        for (const r of db.seo_press_releases) if (gone.has(r.item_id)) r.item_id = null;
        for (const r of db.instagram_posts) if (gone.has(r.item_id)) r.item_id = null;
      }
      if (table === "instagram_posts") {
        const gone = new Set(hit.map((r) => r.id));
        db.instagram_post_media = db.instagram_post_media.filter((m) => !gone.has(m.post_id));
      }
      if (table === "seo_press_releases") {
        const gone = new Set(hit.map((r) => r.id));
        db.seo_backlinks = db.seo_backlinks.filter((b) => !gone.has(b.press_id));
      }
      if (table === "seo_questions") {
        const gone = new Set(hit.map((r) => r.id));
        db.seo_question_results = db.seo_question_results.filter((b) => !gone.has(b.question_id));
      }
      if (!wantsRep) return send(res, 204);
      return json(200, project(hit, select));
    }
    return pgError(res, 405, "PGRST000", "method not allowed");
  }

  // ------------------------------------------------------------------ Storage
  const readRaw = (req) =>
    new Promise((resolve) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => resolve(Buffer.concat(chunks)));
    });
  const storageError = (res, status, error, message) => send(res, status, { statusCode: String(status), error, message }, CORS);
  const newToken = (kind, key, ttlSeconds) => {
    const token = crypto.randomBytes(16).toString("hex");
    storageTokens.set(token, { kind, key, exp: Date.now() + ttlSeconds * 1000 });
    return token;
  };
  const tokenFor = (token, kind, key) => {
    const t = storageTokens.get(String(token));
    return Boolean(t && t.kind === kind && t.key === key && t.exp > Date.now());
  };
  const splitKey = (rest) => {
    const slash = rest.indexOf("/");
    if (slash < 0) return { bucket: rest, path: "" };
    return { bucket: rest.slice(0, slash), path: decodeURIComponent(rest.slice(slash + 1)) };
  };
  async function putObject(req, res, bucket, objectPath, owner, upsert) {
    const spec = BUCKETS[bucket];
    if (!spec) return storageError(res, 404, "Bucket not found", "Bucket not found");
    const bytes = await readRaw(req);
    const type = String(req.headers["content-type"] ?? "").split(";")[0].trim();
    if (type.startsWith("multipart/")) return storageError(res, 400, "invalid_request", "mock storage only accepts raw bodies");
    if (bytes.length > spec.limit) return storageError(res, 413, "Payload too large", "The object exceeded the maximum allowed size");
    if (!spec.types.includes(type)) return storageError(res, 415, "invalid_mime_type", `mime type ${type} is not supported`);
    const key = `${bucket}/${objectPath}`;
    if (objects.has(key) && !upsert) return storageError(res, 409, "Duplicate", "The resource already exists");
    objects.set(key, { bytes, type, owner });
    return send(res, 200, { Key: key, Id: crypto.randomUUID() }, CORS);
  }
  async function handleStorage(req, res, url, sub) {
    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS);
      return res.end();
    }
    // Signed reads and signed uploads need only their token.
    if (sub.startsWith("object/sign/") && req.method === "GET") {
      const { bucket, path: objectPath } = splitKey(sub.slice("object/sign/".length));
      const key = `${bucket}/${objectPath}`;
      if (!tokenFor(url.searchParams.get("token"), "read", key)) return storageError(res, 400, "InvalidJWT", "invalid signature");
      const obj = objects.get(key);
      if (!obj) return storageError(res, 404, "not_found", "Object not found");
      res.writeHead(200, { ...CORS, "Content-Type": obj.type, "Content-Length": obj.bytes.length });
      return res.end(obj.bytes);
    }
    if (sub.startsWith("object/upload/sign/") && req.method === "PUT") {
      const { bucket, path: objectPath } = splitKey(sub.slice("object/upload/sign/".length));
      const t = storageTokens.get(String(url.searchParams.get("token")));
      if (!tokenFor(url.searchParams.get("token"), "upload", `${bucket}/${objectPath}`)) {
        return storageError(res, 400, "InvalidJWT", "invalid signature");
      }
      storageTokens.delete(String(url.searchParams.get("token")));
      return putObject(req, res, bucket, objectPath, t.owner, false);
    }
    // Everything else: signed-in users (the bucket policies are for the authenticated role) or the service role
    // (the cron), which bypasses storage policies like it does row level security.
    const claims = bearerClaims(req);
    if (!claims || (claims.role !== "authenticated" && claims.role !== "service_role")) return storageError(res, 403, "Unauthorized", "new row violates row-level security policy");
    if (sub.startsWith("object/upload/sign/") && req.method === "POST") {
      const { bucket, path: objectPath } = splitKey(sub.slice("object/upload/sign/".length));
      if (!BUCKETS[bucket]) return storageError(res, 404, "Bucket not found", "Bucket not found");
      const token = newToken("upload", `${bucket}/${objectPath}`, 7200);
      storageTokens.get(token).owner = claims.sub;
      return send(res, 200, { url: `/object/upload/sign/${bucket}/${encodeURI(objectPath)}?token=${token}` }, CORS);
    }
    if (sub.startsWith("object/sign/") && req.method === "POST") {
      const bucket = sub.slice("object/sign/".length);
      const body = await readBody(req);
      const ttl = Number(body.expiresIn ?? 60);
      const list = (body.paths ?? []).map((p) => {
        const key = `${bucket}/${p}`;
        if (!objects.has(key)) return { path: p, signedURL: null, error: "Either the object does not exist or you do not have access to it" };
        const token = newToken("read", key, ttl);
        return { path: p, signedURL: `/object/sign/${bucket}/${encodeURI(p)}?token=${token}`, error: null };
      });
      return send(res, 200, list, CORS);
    }
    if (sub.startsWith("object/") && req.method === "DELETE") {
      const bucket = sub.slice("object/".length);
      const body = await readBody(req);
      const removed = [];
      for (const p of body.prefixes ?? []) {
        if (objects.delete(`${bucket}/${p}`)) removed.push({ name: p, bucket_id: bucket });
      }
      return send(res, 200, removed, CORS);
    }
    if (sub.startsWith("object/") && req.method === "POST") {
      const { bucket, path: objectPath } = splitKey(sub.slice("object/".length));
      return putObject(req, res, bucket, objectPath, claims.sub, req.headers["x-upsert"] === "true");
    }
    if (sub.startsWith("object/") && req.method === "GET") {
      const { bucket, path: objectPath } = splitKey(sub.slice("object/".length));
      const obj = objects.get(`${bucket}/${objectPath}`);
      if (!obj) return storageError(res, 404, "not_found", "Object not found");
      res.writeHead(200, { ...CORS, "Content-Type": obj.type, "Content-Length": obj.bytes.length });
      return res.end(obj.bytes);
    }
    return storageError(res, 404, "not_found", `no storage route ${req.method} ${sub}`);
  }

  // ------------------------------------------------------------------ server
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://mock");
      const p = url.pathname;
      if (p.startsWith("/auth/v1/")) return await handleAuth(req, res, url, p.slice("/auth/v1/".length));
      if (p.startsWith("/rest/v1/")) return await handleRest(req, res, url, p.slice("/rest/v1/".length));
      if (p.startsWith("/storage/v1/")) return await handleStorage(req, res, url, p.slice("/storage/v1/".length));
      // Test-only control surface (never reachable from the app).
      if (p === "/__reset" && req.method === "POST") {
        db.marketing_items = [];
        db.ai_usage = [];
        db.calendar_entries = [];
        db.assistant_conversations = [];
        db.assistant_messages = [];
        db.item_photos = [];
        db.seo_audits = [];
        db.seo_questions = [];
        db.seo_question_results = [];
        db.seo_press_releases = [];
        db.seo_backlinks = [];
        db.ai_suggestions = [];
        db.agent_settings = [];
        db.agent_runs = [];
        db.agent_run_steps = [];
        db.agent_actions = [];
        db.instagram_posts = [];
        db.instagram_post_media = [];
        db.instagram_outbox = [];
        db.instagram_design_templates = [];
        db.seo_fix_changes = [];
        db.seo_fix_ticks = [];
        db.seo_fix_drafts = [];
        db.instagram_scheduler = [];
        db.cron_jobs = [];
        serviceLog.length = 0;
        objects.clear();
        storageTokens.clear();
        missingTables.clear();
        return send(res, 200, { ok: true });
      }
      // Test-only: /__clear?tables=seo_audits,seo_fix_ticks empties just those tables (a test file that needs a clean slate).
      if (p === "/__clear" && req.method === "POST") {
        const names = (url.searchParams.get("tables") ?? "").split(",").filter((n) => Array.isArray(db[n]));
        for (const n of names) db[n] = [];
        return send(res, 200, { ok: true, cleared: names });
      }
      // Test-only: /__table?name=calendar_entries&missing=1 hides a table; missing=0 brings it back.
      if (p === "/__table" && req.method === "POST") {
        const name = url.searchParams.get("name");
        if (url.searchParams.get("missing") === "1") missingTables.add(name);
        else missingTables.delete(name);
        return send(res, 200, { ok: true, missing: [...missingTables] });
      }
      // Test-only: insert rows directly, bypassing auth: { table, rows: [...] }.
      if (p === "/__seed" && req.method === "POST") {
        const body = await readBody(req);
        if (!db[body.table]) return send(res, 400, { message: "unknown table" });
        for (const raw of body.rows ?? []) db[body.table].push(defaults(body.table, raw, { sub: userId }));
        return send(res, 200, { ok: true, count: db[body.table].length });
      }
      if (p === "/__state" && req.method === "GET") return send(res, 200, db);
      // Test-only: which REST requests used the service role key.
      if (p === "/__service-log" && req.method === "GET") return send(res, 200, serviceLog);
      // Test-only: change rows directly: { table, match: { col: value }, set: { col: value } }.
      if (p === "/__patch" && req.method === "POST") {
        const body = await readBody(req);
        if (!db[body.table]) return send(res, 400, { message: "unknown table" });
        const hit = db[body.table].filter((r) => Object.entries(body.match ?? {}).every(([k, v]) => r[k] === v));
        for (const r of hit) Object.assign(r, body.set ?? {});
        return send(res, 200, { ok: true, count: hit.length });
      }
      // Test-only: list stored objects (keys, types and sizes; never the bytes).
      if (p === "/__objects" && req.method === "GET") {
        return send(res, 200, [...objects].map(([key, o]) => ({ key, type: o.type, size: o.bytes.length, owner: o.owner })));
      }
      // Test-only: auth behaviour knobs ({ accessTtl, reuseWindowMs, failRefresh, failStatus }) and the auth log.
      if (p === "/__auth" && req.method === "POST") {
        Object.assign(authCfg, await readBody(req));
        if (url.searchParams.get("clearLog") === "1") authLog.length = 0;
        return send(res, 200, authCfg);
      }
      if (p === "/__auth" && req.method === "GET") {
        return send(res, 200, { cfg: authCfg, log: authLog, sessions: [...sessions.values()] });
      }
      if (p === "/__otp" && req.method === "POST") {
        const body = await readBody(req);
        const hash = crypto.randomBytes(12).toString("hex");
        otpHashes.set(hash, body.type ?? "recovery");
        return send(res, 200, { token_hash: hash });
      }
      send(res, 404, { message: "not found" });
    } catch (e) {
      send(res, 500, { message: String(e?.stack ?? e) });
    }
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: actual } = server.address();
      resolve({
        url: `http://127.0.0.1:${actual}`,
        // The app only needs a syntactically valid anon key; GoTrue/PostgREST here ignore its contents.
        anonKey: sign({ iss: "mock-supabase", role: "anon", iat: 0, exp: 4102444800 }),
        // Server-only key for the cron; requests signed with it bypass row level security.
        serviceKey: sign({ iss: "mock-supabase", role: "service_role", iat: 0, exp: 4102444800 }),
        db,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  const s = await start({ port: Number(process.env.MOCK_SUPABASE_PORT ?? 54321), email, password });
  console.log(`mock-supabase listening on ${s.url}`);
}
