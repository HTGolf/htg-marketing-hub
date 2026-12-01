import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearTokenCache, normalizePrivateKey, type GscConfig } from "./gsc-auth";
import { GscError } from "./gsc-errors";
import { resolveGscRange } from "./gsc-data";
import { fetchSearchConsole, gscEndpoints, searchConsoleEnv, searchConsoleResult, type GscData } from "./search-console";

const { privateKey: PEM } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const SITE = "sc-domain:harrytaylorgolf.com";
const EMAIL = "hub-reader@htg.iam.gserviceaccount.com";
const cfg: GscConfig = { siteUrl: SITE, clientEmail: EMAIL, privateKey: normalizePrivateKey(PEM)! };
const range = resolveGscRange("7d", "2026-12-01");
const ENC = encodeURIComponent(SITE);

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Seen {
  url: string;
  method: string;
  auth: string | null;
  body: Record<string, unknown> | null;
}

/** A tiny Google: routes by URL and records every call. */
function fakeGoogle(handlers: {
  token?: () => Response;
  site?: () => Response;
  list?: () => Response;
  query?: (body: Record<string, unknown>) => Response;
}) {
  const seen: Seen[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = typeof init?.body === "string" && init.body.startsWith("{") ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    seen.push({ url, method: init?.method ?? "GET", auth: headers.authorization ?? null, body });
    if (url === "https://oauth2.googleapis.com/token") return handlers.token?.() ?? json(200, { access_token: "tok-1", expires_in: 3600 });
    if (url === `https://www.googleapis.com/webmasters/v3/sites/${ENC}`) return handlers.site?.() ?? json(200, { siteUrl: SITE, permissionLevel: "siteRestrictedUser" });
    if (url === "https://www.googleapis.com/webmasters/v3/sites") return handlers.list?.() ?? json(200, {});
    if (url === `https://www.googleapis.com/webmasters/v3/sites/${ENC}/searchAnalytics/query`) return handlers.query?.(body ?? {}) ?? json(200, {});
    return json(404, { error: { code: 404 } });
  });
  return { fetch, seen };
}

const withData = (body: Record<string, unknown>) => {
  const dims = body.dimensions as string[];
  if (dims[0] === "date") {
    return json(200, {
      rows: [
        { keys: ["2026-11-22"], clicks: 4, impressions: 100, ctr: 0.04, position: 6 },
        { keys: ["2026-11-15"], clicks: 2, impressions: 80, ctr: 0.025, position: 9 },
      ],
    });
  }
  if (dims.join() === "query,page") {
    return json(200, { rows: [{ keys: ["junior golf clubs", "https://harrytaylorgolf.com/collections/junior"], clicks: 3, impressions: 40, ctr: 0.075, position: 4.2 }] });
  }
  if (dims[0] === "query") return json(200, { rows: [{ keys: ["junior golf clubs"], clicks: 3, impressions: 40, ctr: 0.075, position: 4.2 }] });
  return json(200, { rows: [{ keys: ["https://harrytaylorgolf.com/collections/junior"], clicks: 4, impressions: 90, ctr: 0.044, position: 5 }] });
};

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  clearTokenCache();
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errors.mockRestore());

describe("fetchSearchConsole", () => {
  it("checks the property, then reads daily totals and the top queries and pages", async () => {
    const g = fakeGoogle({ query: withData });
    const data = await fetchSearchConsole(cfg, range, { fetch: g.fetch });
    expect(g.seen[0].url).toBe("https://oauth2.googleapis.com/token");
    expect(g.seen[1]).toMatchObject({ method: "GET", auth: "Bearer tok-1" });
    const queries = g.seen.filter((s) => s.url.endsWith("/searchAnalytics/query"));
    expect(queries).toHaveLength(4);
    expect(queries.every((q) => q.method === "POST" && q.auth === "Bearer tok-1")).toBe(true);
    expect(queries.map((q) => (q.body?.dimensions as string[]).join("+")).sort()).toEqual(["date", "page", "query", "query+page"]);
    // The lists read further than the 25 shown, for the opportunity rules; the pairs map queries to pages.
    expect(queries.find((q) => (q.body?.dimensions as string[]).join() === "query")?.body?.rowLimit).toBe(250);
    expect(queries.find((q) => (q.body?.dimensions as string[]).join() === "query,page")?.body?.rowLimit).toBe(1000);
    // One token for every call.
    expect(g.seen.filter((s) => s.url.includes("oauth2"))).toHaveLength(1);

    expect(data.hasData).toBe(true);
    expect(data.permissionLevel).toBe("siteRestrictedUser");
    expect(data.current).toHaveLength(7);
    expect(data.current[0]).toMatchObject({ date: "2026-11-22", clicks: 4, impressions: 100 });
    expect(data.previous[0]).toMatchObject({ date: "2026-11-15", clicks: 2 });
    expect(data.queries).toEqual([{ key: "junior golf clubs", clicks: 3, impressions: 40, ctr: 0.075, position: 4.2 }]);
    expect(data.pages[0].key).toBe("https://harrytaylorgolf.com/collections/junior");
    expect(data.detail.pairs).toEqual([
      { query: "junior golf clubs", page: "https://harrytaylorgolf.com/collections/junior", clicks: 3, impressions: 40, ctr: 0.075, position: 4.2 },
    ]);
  });

  it("uses the test-only base address for the token and the API when GSC_API_BASE_URL is set", async () => {
    expect(gscEndpoints({})).toEqual({});
    const ep = gscEndpoints({ GSC_API_BASE_URL: "http://127.0.0.1:9999/" });
    expect(ep).toEqual({ apiBase: "http://127.0.0.1:9999/webmasters/v3", tokenUrl: "http://127.0.0.1:9999/token" });
    const seen: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      seen.push(url);
      if (url.endsWith("/token")) return json(200, { access_token: "tok-m", expires_in: 3600 });
      if (url.endsWith(`/sites/${ENC}`)) return json(200, { siteUrl: SITE, permissionLevel: "siteRestrictedUser" });
      return json(200, {});
    });
    await fetchSearchConsole(cfg, range, { fetch, ...ep });
    expect(seen.every((u) => u.startsWith("http://127.0.0.1:9999/"))).toBe(true);
  });

  it("reports no data when Google returns no rows (before launch)", async () => {
    const g = fakeGoogle({});
    const data = await fetchSearchConsole(cfg, range, { fetch: g.fetch });
    expect(data.hasData).toBe(false);
    expect(data.current.every((d) => d.clicks === 0 && d.impressions === 0)).toBe(true);
    expect(data.queries).toEqual([]);
  });

  it("says the service account isn't a user when the property can't be seen and nothing similar is listed", async () => {
    const g = fakeGoogle({
      site: () => json(403, { error: { code: 403, status: "PERMISSION_DENIED", errors: [{ reason: "forbidden" }] } }),
      list: () => json(200, { siteEntry: [{ siteUrl: "sc-domain:other.com", permissionLevel: "siteOwner" }] }),
    });
    const err = (await fetchSearchConsole(cfg, range, { fetch: g.fetch }).catch((e) => e)) as GscError;
    expect(err.problem.kind).toBe("no_access");
    expect(err.problem.steps.join(" ")).toContain(EMAIL);
    expect(g.seen.some((s) => s.url.endsWith("/searchAnalytics/query"))).toBe(false);
  });

  it("says the property name is wrong when the same site is visible in another form", async () => {
    const g = fakeGoogle({
      site: () => json(403, { error: { code: 403, errors: [{ reason: "forbidden" }] } }),
      list: () => json(200, { siteEntry: [{ siteUrl: "https://www.harrytaylorgolf.com/", permissionLevel: "siteFullUser" }] }),
    });
    const err = (await fetchSearchConsole(cfg, range, { fetch: g.fetch }).catch((e) => e)) as GscError;
    expect(err.problem.kind).toBe("not_found");
    expect(err.problem.steps[0]).toContain("https://www.harrytaylorgolf.com/");
  });

  it("says the property isn't verified", async () => {
    const g = fakeGoogle({ site: () => json(200, { siteUrl: SITE, permissionLevel: "siteUnverifiedUser" }) });
    const err = (await fetchSearchConsole(cfg, range, { fetch: g.fetch }).catch((e) => e)) as GscError;
    expect(err.problem.kind).toBe("no_access");
    expect(err.problem.message).toMatch(/isn't verified/);
  });

  it("maps the API switched off", async () => {
    const g = fakeGoogle({
      site: () =>
        json(403, {
          error: { code: 403, status: "PERMISSION_DENIED", errors: [{ reason: "accessNotConfigured" }], details: [{ reason: "SERVICE_DISABLED", metadata: { consumer: "projects/77" } }] },
        }),
    });
    const err = (await fetchSearchConsole(cfg, range, { fetch: g.fetch }).catch((e) => e)) as GscError;
    expect(err.problem.kind).toBe("api_disabled");
    expect(err.problem.link?.href).toContain("project=77");
  });

  it("maps quota on a query", async () => {
    const g = fakeGoogle({ query: () => json(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", errors: [{ reason: "rateLimitExceeded" }] } }) });
    const err = (await fetchSearchConsole(cfg, range, { fetch: g.fetch }).catch((e) => e)) as GscError;
    expect(err.problem.kind).toBe("quota");
  });

  it("gets a fresh token once after a 401", async () => {
    let n = 0;
    let siteCalls = 0;
    const g = fakeGoogle({
      token: () => json(200, { access_token: `tok-${++n}`, expires_in: 3600 }),
      site: () => (++siteCalls === 1 ? json(401, { error: { code: 401 } }) : json(200, { siteUrl: SITE, permissionLevel: "siteOwner" })),
    });
    const data = await fetchSearchConsole(cfg, range, { fetch: g.fetch });
    expect(data.permissionLevel).toBe("siteOwner");
    expect(n).toBe(2);
  });

  it("maps a rejected key before any API call, without leaking the token or key", async () => {
    const g = fakeGoogle({ token: () => json(400, { error: "invalid_grant", error_description: "Invalid JWT Signature." }) });
    const err = (await fetchSearchConsole(cfg, range, { fetch: g.fetch }).catch((e) => e)) as GscError;
    expect(err.problem.kind).toBe("key_rejected");
    expect(g.seen).toHaveLength(1);
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/BEGIN|tok-/);
  });
});

describe("searchConsoleResult", () => {
  const env = { GSC_SITE_URL: SITE, GSC_CLIENT_EMAIL: EMAIL, GSC_PRIVATE_KEY: PEM.replace(/\n/g, "\\n") };
  const data = { hasData: false } as GscData;

  it("is not connected with variables missing, naming them", async () => {
    const load = vi.fn();
    const r = await searchConsoleResult(range, load, { GSC_SITE_URL: SITE });
    expect(r.status).toBe("not_connected");
    expect(r.status !== "ok" && r.problem.missing).toEqual(["GSC_CLIENT_EMAIL", "GSC_PRIVATE_KEY"]);
    expect(load).not.toHaveBeenCalled();
  });

  it("is an error for an unreadable key, with the email still shown", async () => {
    const r = await searchConsoleResult(range, vi.fn(), { ...env, GSC_PRIVATE_KEY: "abc" });
    expect(r.status).toBe("error");
    expect(r.status !== "ok" && r.problem.kind).toBe("bad_key");
    expect(r.context.clientEmail).toBe(EMAIL);
  });

  it("passes the cleaned config to the loader", async () => {
    const load = vi.fn(async (c: GscConfig) => {
      expect(c.privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----\n/);
      return { data, fetchedAt: "2026-12-01T10:00:00.000Z" };
    });
    const r = await searchConsoleResult(range, load, env);
    expect(r).toEqual({ status: "ok", data, fetchedAt: "2026-12-01T10:00:00.000Z", context: { siteUrl: SITE, clientEmail: EMAIL } });
  });

  it("turns failures into problems", async () => {
    const known = await searchConsoleResult(range, async () => {
      throw new GscError({ kind: "quota", title: "t", message: "m", steps: [] });
    }, env);
    expect(known.status === "error" && known.problem.kind).toBe("quota");
    const unknown = await searchConsoleResult(range, async () => {
      throw new Error("secret-ish detail");
    }, env);
    expect(unknown.status === "error" && unknown.problem.kind).toBe("unavailable");
    expect(JSON.stringify(unknown)).not.toContain("secret-ish");
  });
});

describe("searchConsoleEnv", () => {
  it("lists unset variable names", () => {
    expect(searchConsoleEnv({ GSC_SITE_URL: "x", GSC_CLIENT_EMAIL: " " })).toEqual({ configured: false, missing: ["GSC_CLIENT_EMAIL", "GSC_PRIVATE_KEY"] });
  });
});

describe("gscEndpoints safety", () => {
  it("ignores a base address that is not on this machine", () => {
    expect(gscEndpoints({ GSC_API_BASE_URL: "https://example.com/" })).toEqual({});
    expect(gscEndpoints({ GSC_API_BASE_URL: "not a url" })).toEqual({});
  });
});
