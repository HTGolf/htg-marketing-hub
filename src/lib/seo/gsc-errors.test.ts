import { describe, expect, it } from "vitest";
import {
  GscError,
  apiDisabledProblem,
  badKeyProblem,
  badSiteProblem,
  errorReasons,
  mapApiError,
  mapTokenError,
  missingProblem,
  noAccessProblem,
  notFoundProblem,
  projectNumberFrom,
  siteHost,
  siteUrlKind,
} from "./gsc-errors";

const ctx = { siteUrl: "sc-domain:harrytaylorgolf.com", clientEmail: "hub-reader@htg.iam.gserviceaccount.com" };
const apiError = (code: number, status: string, reason: string, message = "", details: unknown[] = []) => ({
  error: { code, status, message, errors: [{ reason, domain: "global", message }], details },
});

describe("siteUrlKind and siteHost", () => {
  it("tells Domain and URL-prefix properties apart", () => {
    expect(siteUrlKind("sc-domain:example.com")).toBe("domain");
    expect(siteUrlKind("https://example.com/")).toBe("url-prefix");
    expect(siteHost("sc-domain:Example.com")).toBe("example.com");
    expect(siteHost("https://www.example.com/shop/")).toBe("example.com");
  });
});

describe("config problems", () => {
  it("names missing variables only", () => {
    const p = missingProblem(["GSC_SITE_URL", "GSC_PRIVATE_KEY"]);
    expect(p.message).toBe("These Vercel variables are missing: GSC_SITE_URL, GSC_PRIVATE_KEY.");
    expect(p.missing).toEqual(["GSC_SITE_URL", "GSC_PRIVATE_KEY"]);
    expect(p.steps.join(" ")).toMatch(/Redeploy/);
  });

  it("explains an unreadable key", () => {
    expect(badKeyProblem().message).toBe("The private key in Vercel isn't a valid key: paste the whole key including the BEGIN and END lines.");
  });

  it("suggests the Domain form for a bare domain", () => {
    const p = badSiteProblem("harrytaylorgolf.com");
    expect(p.kind).toBe("bad_site");
    expect(p.steps[0]).toBe("For a Domain property set GSC_SITE_URL to sc-domain:harrytaylorgolf.com.");
    expect(p.message).toContain("https://example.com/");
  });
});

describe("mapTokenError", () => {
  it("maps a deleted or wrong key", () => {
    const p = mapTokenError(400, { error: "invalid_grant", error_description: "Invalid JWT Signature." }, ctx);
    expect(p.kind).toBe("key_rejected");
    expect(p.message).toMatch(/deleted or replaced/);
    expect(p.steps[0]).toContain(ctx.clientEmail);
    expect(mapTokenError(400, { error: "invalid_grant", error_description: "account not found" }).kind).toBe("key_rejected");
    expect(mapTokenError(401, { error: "invalid_client" }).kind).toBe("key_rejected");
    expect(mapTokenError(401, { error: "unauthorized_client" }).kind).toBe("key_rejected");
  });

  it("maps a clock problem", () => {
    const p = mapTokenError(400, {
      error: "invalid_grant",
      error_description: "Invalid JWT: Token must be a short-lived token (60 minutes) and in a reasonable timeframe. Check your iat and exp values",
    });
    expect(p.kind).toBe("key_rejected");
    expect(p.message).toMatch(/time on the server/);
  });

  it("maps quota, outages and the unknown", () => {
    expect(mapTokenError(429, null).kind).toBe("quota");
    expect(mapTokenError(503, null).kind).toBe("unavailable");
    expect(mapTokenError(418, null).kind).toBe("unknown");
    expect(mapTokenError(418, null).message).toContain("418");
  });
});

describe("mapApiError", () => {
  it("maps the API switched off, with the project from ErrorInfo", () => {
    const body = apiError(403, "PERMISSION_DENIED", "accessNotConfigured", "Google Search Console API has not been used in project 123456789 before or it is disabled.", [
      { "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "SERVICE_DISABLED", metadata: { consumer: "projects/123456789" } },
    ]);
    const p = mapApiError(403, body, ctx);
    expect(p.kind).toBe("api_disabled");
    expect(p.steps[0]).toContain('"Google Search Console API"');
    expect(p.steps[0]).toContain("Enable");
    expect(p.link?.href).toBe("https://console.cloud.google.com/apis/library/searchconsole.googleapis.com?project=123456789");
    expect(p.message).not.toContain("has not been used");
  });

  it("spots the API switched off from SERVICE_DISABLED or the message alone", () => {
    expect(mapApiError(403, { error: { code: 403, details: [{ reason: "SERVICE_DISABLED" }] } }).kind).toBe("api_disabled");
    expect(mapApiError(403, { error: { code: 403, message: "… has not been used in project 42 before or it is disabled" } }).kind).toBe("api_disabled");
    expect(projectNumberFrom({ error: { message: "used in project 42 before" } })).toBe("42");
    expect(projectNumberFrom({ error: { details: [{ metadata: { consumer: "projects/abc" } }] } })).toBeNull();
    expect(apiDisabledProblem("x<y").link?.href).toBe("https://console.cloud.google.com/apis/library/searchconsole.googleapis.com");
  });

  it("maps no permission on the property, naming the service account", () => {
    const p = mapApiError(403, apiError(403, "PERMISSION_DENIED", "forbidden", "User does not have sufficient permission for site"), ctx);
    expect(p.kind).toBe("no_access");
    expect(p.steps.join(" ")).toContain("Settings, Users and permissions");
    expect(p.steps.join(" ")).toContain(ctx.clientEmail);
    expect(p.message).toContain(ctx.siteUrl);
    expect(mapApiError(403, apiError(403, "PERMISSION_DENIED", "insufficientPermissions")).kind).toBe("no_access");
  });

  it("maps quota from 429 and from a 403 reason", () => {
    expect(mapApiError(429, apiError(429, "RESOURCE_EXHAUSTED", "rateLimitExceeded")).kind).toBe("quota");
    expect(mapApiError(403, apiError(403, "PERMISSION_DENIED", "quotaExceeded")).kind).toBe("quota");
    expect(mapApiError(429, null).kind).toBe("quota");
  });

  it("maps not found, bad site URLs, 401 and outages", () => {
    expect(mapApiError(404, apiError(404, "NOT_FOUND", "notFound"), ctx).kind).toBe("not_found");
    expect(mapApiError(400, { error: { message: "Invalid site URL" } }, ctx).kind).toBe("not_found");
    expect(mapApiError(400, { error: { message: "Bad dates" } }).kind).toBe("unknown");
    expect(mapApiError(401, null).kind).toBe("key_rejected");
    expect(mapApiError(500, null).kind).toBe("unavailable");
  });

  it("collects reasons from errors and details", () => {
    expect(errorReasons(apiError(403, "PERMISSION_DENIED", "forbidden", "", [{ reason: "X" }]))).toEqual(["permission_denied", "forbidden", "x"]);
    expect(errorReasons(null)).toEqual([]);
  });
});

describe("property problems", () => {
  it("explains the two property forms and shows the configured one", () => {
    const p = notFoundProblem(ctx);
    expect(p.message).toContain('GSC_SITE_URL is set to "sc-domain:harrytaylorgolf.com", the form for a Domain property.');
    expect(p.message).toContain("sc-domain:example.com");
    expect(p.message).toContain("https://example.com/");
    const prefix = notFoundProblem({ siteUrl: "https://harrytaylorgolf.com/" });
    expect(prefix.message).toContain("the form for a URL-prefix property");
  });

  it("suggests the property the service account can see", () => {
    expect(notFoundProblem(ctx, ["https://www.harrytaylorgolf.com/"]).steps[0]).toBe(
      'The service account can see "https://www.harrytaylorgolf.com/". Set GSC_SITE_URL to exactly that.',
    );
  });

  it("covers an unverified property", () => {
    expect(noAccessProblem(ctx, true).message).toMatch(/isn't verified/);
  });

  it("carries the problem on the error", () => {
    const e = new GscError(badKeyProblem());
    expect(e.message).toBe(badKeyProblem().message);
    expect(e.problem.kind).toBe("bad_key");
  });
});
