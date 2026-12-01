import { generateKeyPairSync, verify } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  GOOGLE_TOKEN_URL,
  GSC_SCOPE,
  JWT_BEARER,
  buildJwt,
  clearTokenCache,
  getAccessToken,
  normalizePrivateKey,
  normalizeSiteUrl,
  parseServiceAccountJson,
  readGscConfig,
  tokenRequestBody,
  unquote,
  type GscConfig,
} from "./gsc-auth";
import { GscError } from "./gsc-errors";

const { privateKey: PKCS8, publicKey: PUBLIC } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const { privateKey: PKCS1 } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const { privateKey: EC } = generateKeyPairSync("ec", {
  namedCurve: "P-256",
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const EMAIL = "hub-reader@htg-project.iam.gserviceaccount.com";
const SITE = "sc-domain:harrytaylorgolf.com";
const escaped = (pem: string) => pem.replace(/\n/g, "\\n");
const base64Body = (pem: string) => pem.split("\n").filter((l) => l && !l.startsWith("-----")).join("");

describe("unquote", () => {
  it("strips whitespace and matching quotes, repeatedly", () => {
    expect(unquote('  "abc"  ')).toBe("abc");
    expect(unquote(`'"abc"'`)).toBe("abc");
    expect(unquote('"abc')).toBe('"abc');
    expect(unquote(undefined)).toBe("");
  });
});

describe("normalizePrivateKey", () => {
  it("accepts a clean PKCS#8 key", () => {
    const pem = normalizePrivateKey(PKCS8);
    expect(pem).toMatch(/^-----BEGIN PRIVATE KEY-----\n/);
    expect(pem).toMatch(/\n-----END PRIVATE KEY-----\n$/);
    expect(base64Body(pem!)).toBe(base64Body(PKCS8));
  });

  it("accepts a PKCS#1 RSA key", () => {
    expect(normalizePrivateKey(PKCS1)).toMatch(/^-----BEGIN RSA PRIVATE KEY-----/);
  });

  it("turns literal \\n sequences into newlines", () => {
    expect(base64Body(normalizePrivateKey(escaped(PKCS8))!)).toBe(base64Body(PKCS8));
  });

  it("accepts surrounding quotes, with literal \\n", () => {
    expect(normalizePrivateKey(`"${escaped(PKCS8)}"`)).not.toBeNull();
    expect(normalizePrivateKey(`'${PKCS8}'`)).not.toBeNull();
  });

  it("accepts Windows line endings and literal \\r\\n", () => {
    expect(normalizePrivateKey(PKCS8.replace(/\n/g, "\r\n"))).not.toBeNull();
    expect(normalizePrivateKey(PKCS8.replace(/\n/g, "\\r\\n"))).not.toBeNull();
  });

  it("accepts the key squashed onto one line with spaces", () => {
    expect(normalizePrivateKey(PKCS8.replace(/\n/g, " "))).not.toBeNull();
  });

  it("pulls private_key out of the whole service account JSON", () => {
    const json = JSON.stringify({ type: "service_account", client_email: EMAIL, private_key: PKCS8 });
    expect(base64Body(normalizePrivateKey(json)!)).toBe(base64Body(PKCS8));
    // The same JSON with its quotes escaped once more.
    expect(normalizePrivateKey(JSON.stringify(json).slice(1, -1))).not.toBeNull();
    // Or as a JSON string.
    expect(normalizePrivateKey(JSON.stringify(json))).not.toBeNull();
  });

  it("rejects JSON without a private key", () => {
    expect(normalizePrivateKey(JSON.stringify({ client_email: EMAIL }))).toBeNull();
  });

  it("rejects a key without BEGIN and END lines", () => {
    expect(normalizePrivateKey(base64Body(PKCS8))).toBeNull();
  });

  it("rejects a damaged key, an empty value and a non-RSA key", () => {
    expect(normalizePrivateKey("-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----")).toBeNull();
    expect(normalizePrivateKey("")).toBeNull();
    expect(normalizePrivateKey("   ")).toBeNull();
    expect(normalizePrivateKey(EC)).toBeNull();
  });

  it("rejects a public key", () => {
    expect(normalizePrivateKey(PUBLIC)).toBeNull();
  });
});

describe("parseServiceAccountJson", () => {
  it("returns null for anything that isn't JSON", () => {
    expect(parseServiceAccountJson(PKCS8)).toBeNull();
    expect(parseServiceAccountJson("{not json")).toBeNull();
  });

  it("reads client_email and private_key", () => {
    expect(parseServiceAccountJson(JSON.stringify({ client_email: ` ${EMAIL} `, private_key: "k" }))).toEqual({
      clientEmail: EMAIL,
      privateKey: "k",
    });
  });
});

describe("normalizeSiteUrl", () => {
  it("keeps Domain properties, lower-cased", () => {
    expect(normalizeSiteUrl("sc-domain:HarryTaylorGolf.com")).toBe(SITE);
    expect(normalizeSiteUrl(' "sc-domain:harrytaylorgolf.com" ')).toBe(SITE);
    expect(normalizeSiteUrl("SC-DOMAIN: harrytaylorgolf.com")).toBe(SITE);
  });

  it("keeps URL-prefix properties with their slash", () => {
    expect(normalizeSiteUrl("https://www.harrytaylorgolf.com")).toBe("https://www.harrytaylorgolf.com/");
    expect(normalizeSiteUrl("https://harrytaylorgolf.com/shop/")).toBe("https://harrytaylorgolf.com/shop/");
    expect(normalizeSiteUrl("http://example.com/")).toBe("http://example.com/");
  });

  it("rejects anything else", () => {
    expect(normalizeSiteUrl("harrytaylorgolf.com")).toBeNull();
    expect(normalizeSiteUrl("sc-domain:https://harrytaylorgolf.com")).toBeNull();
    expect(normalizeSiteUrl("sc-domain:")).toBeNull();
    expect(normalizeSiteUrl("https://example.com/?a=1")).toBeNull();
    expect(normalizeSiteUrl("ftp://example.com/")).toBeNull();
    expect(normalizeSiteUrl("https://localhost/")).toBeNull();
    expect(normalizeSiteUrl("")).toBeNull();
  });
});

describe("readGscConfig", () => {
  const env = { GSC_SITE_URL: SITE, GSC_CLIENT_EMAIL: EMAIL, GSC_PRIVATE_KEY: escaped(PKCS8) };

  it("reads a good setup", () => {
    const r = readGscConfig(env);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.siteUrl).toBe(SITE);
      expect(r.config.clientEmail).toBe(EMAIL);
      expect(r.config.privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----\n/);
    }
  });

  it("names every missing variable", () => {
    const r = readGscConfig({});
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problem.kind).toBe("missing");
      expect(r.problem.missing).toEqual(["GSC_SITE_URL", "GSC_CLIENT_EMAIL", "GSC_PRIVATE_KEY"]);
    }
    const one = readGscConfig({ ...env, GSC_CLIENT_EMAIL: "  " });
    expect(!one.ok && one.problem.missing).toEqual(["GSC_CLIENT_EMAIL"]);
    expect(!one.ok && one.problem.message).toBe("This Vercel variable is missing: GSC_CLIENT_EMAIL.");
  });

  it("takes client_email from the JSON pasted into GSC_PRIVATE_KEY", () => {
    const json = JSON.stringify({ client_email: EMAIL, private_key: PKCS8 });
    const r = readGscConfig({ GSC_SITE_URL: SITE, GSC_PRIVATE_KEY: json });
    expect(r.ok && r.config.clientEmail).toBe(EMAIL);
  });

  it("accepts the JSON pasted into GSC_CLIENT_EMAIL by mistake", () => {
    const json = JSON.stringify({ client_email: EMAIL, private_key: PKCS8 });
    const r = readGscConfig({ GSC_SITE_URL: SITE, GSC_CLIENT_EMAIL: json });
    expect(r.ok && r.config.clientEmail).toBe(EMAIL);
  });

  it("reports a bad email, site or key", () => {
    const email = readGscConfig({ ...env, GSC_CLIENT_EMAIL: "hub-reader" });
    expect(!email.ok && email.problem.kind).toBe("bad_email");
    const site = readGscConfig({ ...env, GSC_SITE_URL: "harrytaylorgolf.com" });
    expect(!site.ok && site.problem.kind).toBe("bad_site");
    expect(!site.ok && site.problem.steps[0]).toContain("sc-domain:harrytaylorgolf.com");
    const key = readGscConfig({ ...env, GSC_PRIVATE_KEY: base64Body(PKCS8) });
    expect(key.ok).toBe(false);
    if (!key.ok) {
      expect(key.problem.kind).toBe("bad_key");
      expect(key.problem.message).toBe(
        "The private key in Vercel isn't a valid key: paste the whole key including the BEGIN and END lines.",
      );
      expect(key.context.clientEmail).toBe(EMAIL);
      expect(JSON.stringify(key)).not.toContain(base64Body(PKCS8).slice(10, 60));
    }
  });
});

function decode(part: string) {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

describe("buildJwt", () => {
  const pem = normalizePrivateKey(PKCS8)!;

  it("has the RS256 header and Google's claims", () => {
    const jwt = buildJwt(EMAIL, pem, 1_800_000_000);
    const [h, c, s] = jwt.split(".");
    expect(decode(h)).toEqual({ alg: "RS256", typ: "JWT" });
    expect(decode(c)).toEqual({ iss: EMAIL, scope: GSC_SCOPE, aud: GOOGLE_TOKEN_URL, iat: 1_800_000_000, exp: 1_800_003_600 });
    expect(GSC_SCOPE).toBe("https://www.googleapis.com/auth/webmasters.readonly");
    expect(GOOGLE_TOKEN_URL).toBe("https://oauth2.googleapis.com/token");
    // base64url: no padding, no + or /.
    expect(jwt).not.toMatch(/[=+/\s]/);
    expect(s.length).toBeGreaterThan(300);
  });

  it("is signed by the private key", () => {
    const jwt = buildJwt(EMAIL, pem, 1_800_000_000);
    const [h, c, s] = jwt.split(".");
    expect(verify("sha256", Buffer.from(`${h}.${c}`), PUBLIC, Buffer.from(s, "base64url"))).toBe(true);
    expect(verify("sha256", Buffer.from(`${h}.${c}x`), PUBLIC, Buffer.from(s, "base64url"))).toBe(false);
  });

  it("builds the token request form", () => {
    const form = new URLSearchParams(tokenRequestBody("a.b.c"));
    expect(form.get("grant_type")).toBe(JWT_BEARER);
    expect(JWT_BEARER).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(form.get("assertion")).toBe("a.b.c");
  });
});

describe("getAccessToken", () => {
  const cfg: GscConfig = { siteUrl: SITE, clientEmail: EMAIL, privateKey: normalizePrivateKey(PKCS8)! };
  const T0 = 1_800_000_000_000;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  beforeEach(() => clearTokenCache());

  it("posts a signed assertion to the token endpoint", async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => json(200, { access_token: "tok-1", expires_in: 3600, token_type: "Bearer" }));
    expect(await getAccessToken(cfg, { fetch, now: () => T0 })).toBe("tok-1");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(GOOGLE_TOKEN_URL);
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>)["content-type"]).toBe("application/x-www-form-urlencoded");
    const form = new URLSearchParams(String(init?.body));
    expect(form.get("grant_type")).toBe(JWT_BEARER);
    const [h, c, s] = form.get("assertion")!.split(".");
    expect(decode(c).iat).toBe(T0 / 1000);
    expect(verify("sha256", Buffer.from(`${h}.${c}`), PUBLIC, Buffer.from(s, "base64url"))).toBe(true);
  });

  it("reuses the token until five minutes before it expires", async () => {
    let n = 0;
    const fetch = vi.fn(async () => json(200, { access_token: `tok-${++n}`, expires_in: 3600 }));
    let now = T0;
    const deps = { fetch, now: () => now };
    expect(await getAccessToken(cfg, deps)).toBe("tok-1");
    now = T0 + 54 * 60_000;
    expect(await getAccessToken(cfg, deps)).toBe("tok-1");
    expect(fetch).toHaveBeenCalledTimes(1);
    now = T0 + 56 * 60_000;
    expect(await getAccessToken(cfg, deps)).toBe("tok-2");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("shares one request between concurrent callers", async () => {
    const fetch = vi.fn(async () => json(200, { access_token: "tok", expires_in: 3600 }));
    const [a, b] = await Promise.all([getAccessToken(cfg, { fetch, now: () => T0 }), getAccessToken(cfg, { fetch, now: () => T0 })]);
    expect([a, b]).toEqual(["tok", "tok"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("never reuses a token after the key changes", async () => {
    let n = 0;
    const fetch = vi.fn(async () => json(200, { access_token: `tok-${++n}`, expires_in: 3600 }));
    await getAccessToken(cfg, { fetch, now: () => T0 });
    const rotated = { ...cfg, privateKey: normalizePrivateKey(PKCS1)! };
    expect(await getAccessToken(rotated, { fetch, now: () => T0 })).toBe("tok-2");
  });

  it("maps invalid_grant to a rejected key, without the key or Google's text", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn(async () => json(400, { error: "invalid_grant", error_description: "Invalid JWT Signature." }));
    const err = await getAccessToken(cfg, { fetch, now: () => T0 }).catch((e) => e);
    expect(err).toBeInstanceOf(GscError);
    expect((err as GscError).problem.kind).toBe("key_rejected");
    const shown = JSON.stringify((err as GscError).problem) + (err as Error).message;
    expect(shown).not.toContain("Invalid JWT Signature");
    expect(shown).not.toContain(base64Body(PKCS8).slice(10, 60));
    expect(errors.mock.calls.join(" ")).not.toContain("BEGIN");
    errors.mockRestore();
    // Failures are not cached.
    const ok = vi.fn(async () => json(200, { access_token: "tok", expires_in: 3600 }));
    expect(await getAccessToken(cfg, { fetch: ok, now: () => T0 })).toBe("tok");
  });

  it("maps a network failure and a timeout", async () => {
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(((await getAccessToken(cfg, { fetch: down }).catch((e) => e)) as GscError).problem.kind).toBe("unavailable");
    const slow = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    expect(((await getAccessToken(cfg, { fetch: slow }).catch((e) => e)) as GscError).problem.kind).toBe("timeout");
  });

  it("treats a 200 without a token as a failure", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn(async () => json(200, { nothing: true }));
    expect(await getAccessToken(cfg, { fetch }).catch((e) => e)).toBeInstanceOf(GscError);
    errors.mockRestore();
  });
});
