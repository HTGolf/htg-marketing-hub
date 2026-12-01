/**
 * Google service account sign-in for Search Console, with node's crypto and fetch only (no Google library).
 *
 * Flow (developers.google.com/identity/protocols/oauth2/service-account): sign a JWT with RS256 whose claims
 * are iss = the service account email, scope, aud = https://oauth2.googleapis.com/token, iat and exp (at most an
 * hour later); POST it to the token endpoint as grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer; use the
 * returned access_token as a Bearer token until shortly before expires_in runs out.
 *
 * The private key and the access token are never logged, returned to the page or put in an error.
 */
import { createHash, createPrivateKey, sign } from "node:crypto";
import { GscError, badEmailProblem, badKeyProblem, badSiteProblem, mapTokenError, missingProblem, timeoutProblem, unavailableProblem, type GscContext, type GscProblem, type TokenErrorBody } from "./gsc-errors";

export const GSC_ENV = ["GSC_SITE_URL", "GSC_CLIENT_EMAIL", "GSC_PRIVATE_KEY"] as const;
export const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const JWT_BEARER = "urn:ietf:params:oauth:grant-type:jwt-bearer";
/** Google allows at most an hour between iat and exp. */
const JWT_LIFETIME_S = 3600;
/** Get a new token when the cached one has less than this left. */
const TOKEN_MARGIN_MS = 5 * 60_000;
const TIMEOUT_MS = 10_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Strips whitespace and one or more layers of matching surrounding quotes. */
export function unquote(value: string | undefined | null): string {
  let v = (value ?? "").trim();
  while (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'") || (v[0] === "`" && v.at(-1) === "`"))) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

interface ServiceAccountJson {
  private_key?: unknown;
  client_email?: unknown;
}

/** The service account JSON file, when that is what was pasted (possibly quoted or JSON-escaped once more). */
export function parseServiceAccountJson(value: string): { privateKey: string | null; clientEmail: string | null } | null {
  let v: unknown = unquote(value);
  for (let i = 0; i < 3 && typeof v === "string"; i++) {
    const s = v.trim();
    if (!s.startsWith("{") && !s.startsWith('"{')) return null;
    try {
      v = JSON.parse(s);
    } catch {
      // A JSON file pasted with its quotes escaped once more: {\"type\": …}.
      if (!s.includes('\\"')) return null;
      try {
        v = JSON.parse(`"${s}"`);
      } catch {
        return null;
      }
    }
  }
  if (!v || typeof v !== "object") return null;
  const j = v as ServiceAccountJson;
  return {
    privateKey: typeof j.private_key === "string" && j.private_key.trim() ? j.private_key : null,
    clientEmail: typeof j.client_email === "string" && j.client_email.trim() ? j.client_email.trim() : null,
  };
}

const PEM_RE = /-----BEGIN ([A-Z ]*PRIVATE KEY)-----([\s\S]*?)-----END \1-----/;

/**
 * A pasted private key to a clean PEM, or null when it isn't one. Accepts literal "\n" (and "\r\n") sequences,
 * surrounding quotes, Windows line endings, the key squashed onto one line with spaces, and the whole service
 * account JSON. Only RSA private keys pass (Google service account keys are RSA).
 */
export function normalizePrivateKey(raw: string | undefined | null): string | null {
  let v = unquote(raw);
  if (!v) return null;
  const json = parseServiceAccountJson(v);
  if (json) {
    if (!json.privateKey) return null;
    v = unquote(json.privateKey);
  }
  v = v.replace(/\\r\\n|\\n|\\r/g, "\n").replace(/\r\n?/g, "\n");
  const m = PEM_RE.exec(v);
  if (!m) return null;
  const label = m[1];
  const body = m[2].replace(/[^A-Za-z0-9+/=]/g, "");
  if (!body) return null;
  const lines = body.match(/.{1,64}/g) ?? [];
  const pem = `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
  try {
    const key = createPrivateKey(pem);
    if (key.type !== "private" || key.asymmetricKeyType !== "rsa") return null;
  } catch {
    return null;
  }
  return pem;
}

/**
 * GSC_SITE_URL to the exact property name Search Console uses, or null. Domain properties are
 * "sc-domain:example.com"; URL-prefix properties are the full address ("https://example.com/", always with the
 * slash Search Console stores).
 */
export function normalizeSiteUrl(raw: string | undefined | null): string | null {
  const v = unquote(raw);
  const domain = /^sc-domain:\s*(.+)$/i.exec(v);
  if (domain) {
    const host = domain[1].trim().toLowerCase().replace(/\.$/, "");
    return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(host) ? `sc-domain:${host}` : null;
  }
  if (!/^https?:\/\//i.test(v)) return null;
  try {
    const u = new URL(v);
    if (!u.hostname.includes(".") || u.search || u.hash || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

export interface GscConfig {
  siteUrl: string;
  clientEmail: string;
  /** Clean PEM. Server only: never send it to the page. */
  privateKey: string;
}

export type GscConfigResult = { ok: true; config: GscConfig } | { ok: false; problem: GscProblem; context: GscContext };

/**
 * Reads and checks the three variables. The whole service account JSON is accepted in GSC_PRIVATE_KEY (or, by
 * mistake, in GSC_CLIENT_EMAIL): its private_key and client_email fill in whatever is missing.
 */
export function readGscConfig(env: Record<string, string | undefined> = process.env): GscConfigResult {
  const rawSite = unquote(env.GSC_SITE_URL);
  let rawEmail = unquote(env.GSC_CLIENT_EMAIL);
  let rawKey = env.GSC_PRIVATE_KEY ?? "";

  const fromKey = parseServiceAccountJson(rawKey);
  const fromEmail = parseServiceAccountJson(rawEmail);
  if (fromEmail) {
    rawEmail = fromEmail.clientEmail ?? "";
    if (!unquote(rawKey) && fromEmail.privateKey) rawKey = fromEmail.privateKey;
  }
  if (fromKey?.clientEmail && !rawEmail) rawEmail = fromKey.clientEmail;

  const missing: string[] = [];
  if (!rawSite) missing.push("GSC_SITE_URL");
  if (!rawEmail) missing.push("GSC_CLIENT_EMAIL");
  if (!unquote(rawKey)) missing.push("GSC_PRIVATE_KEY");
  const context: GscContext = { siteUrl: rawSite || null, clientEmail: rawEmail && rawEmail.includes("@") ? rawEmail : null };
  if (missing.length) return { ok: false, problem: missingProblem(missing), context };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) return { ok: false, problem: badEmailProblem(), context };
  const siteUrl = normalizeSiteUrl(rawSite);
  if (!siteUrl) return { ok: false, problem: badSiteProblem(rawSite), context };
  const privateKey = normalizePrivateKey(rawKey);
  if (!privateKey) return { ok: false, problem: badKeyProblem(), context: { siteUrl, clientEmail: rawEmail } };
  return { ok: true, config: { siteUrl, clientEmail: rawEmail, privateKey } };
}

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");

/** The signed assertion for the token endpoint. `nowS` is seconds since the epoch. */
export function buildJwt(clientEmail: string, privateKey: string, nowS: number, scope: string = GSC_SCOPE): string {
  const header = { alg: "RS256", typ: "JWT" };
  const claims = { iss: clientEmail, scope, aud: GOOGLE_TOKEN_URL, iat: nowS, exp: nowS + JWT_LIFETIME_S };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = sign("sha256", Buffer.from(input), privateKey);
  return `${input}.${b64url(signature)}`;
}

/** Form body for the token request. */
export function tokenRequestBody(assertion: string): string {
  return new URLSearchParams({ grant_type: JWT_BEARER, assertion }).toString();
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

const tokens = new Map<string, CachedToken>();
const pending = new Map<string, Promise<CachedToken>>();

/** Cache key per account and key, so a rotated key never reuses the old key's token. */
function tokenKey(cfg: GscConfig): string {
  return `${cfg.clientEmail}|${createHash("sha256").update(cfg.privateKey).digest("hex").slice(0, 16)}`;
}

/** For tests, and after a 401 from the API. */
export function clearTokenCache(): void {
  tokens.clear();
  pending.clear();
}

export function dropToken(cfg: GscConfig): void {
  tokens.delete(tokenKey(cfg));
}

export interface AuthDeps {
  fetch?: FetchLike;
  /** Milliseconds since the epoch. */
  now?: () => number;
  /** The token endpoint; Google's unless the end-to-end tests point it at their mock. */
  tokenUrl?: string;
}

async function requestToken(cfg: GscConfig, fetchFn: FetchLike, nowMs: number, tokenUrl: string): Promise<CachedToken> {
  const ctx = { siteUrl: cfg.siteUrl, clientEmail: cfg.clientEmail };
  const assertion = buildJwt(cfg.clientEmail, cfg.privateKey, Math.floor(nowMs / 1000));
  let res: Response;
  try {
    res = await fetchFn(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: tokenRequestBody(assertion),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new GscError(timeout ? timeoutProblem() : unavailableProblem());
  }
  const body = (await res.json().catch(() => null)) as (TokenErrorBody & { access_token?: unknown; expires_in?: unknown }) | null;
  if (!res.ok || !body || typeof body.access_token !== "string" || !body.access_token) {
    // Only the status and Google's short error code are logged; never the assertion, key or description.
    console.error(`[gsc] token error: status=${res.status} error=${typeof body?.error === "string" ? body.error.slice(0, 40) : "none"}`);
    throw new GscError(mapTokenError(res.status, body, ctx));
  }
  const seconds = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
  return { token: body.access_token, expiresAt: nowMs + seconds * 1000 };
}

/**
 * A Bearer token for Search Console, from memory while it has more than five minutes left. Concurrent callers
 * share one request.
 */
export async function getAccessToken(cfg: GscConfig, deps: AuthDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now;
  const key = tokenKey(cfg);
  const hit = tokens.get(key);
  if (hit && hit.expiresAt - now() > TOKEN_MARGIN_MS) return hit.token;
  let p = pending.get(key);
  if (!p) {
    p = requestToken(cfg, deps.fetch ?? fetch, now(), deps.tokenUrl ?? GOOGLE_TOKEN_URL).finally(() => pending.delete(key));
    pending.set(key, p);
  }
  const fresh = await p;
  tokens.set(key, fresh);
  return fresh.token;
}
