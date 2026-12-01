/**
 * Google Search Console problems in plain English. Every state the owner can hit (a missing variable, an
 * unreadable key, a rejected key, the API switched off, the service account not added to the property, the
 * wrong property address, the quota) becomes one panel with the next step.
 *
 * Nothing here ever echoes Google's own error text, the private key or an access token. The service account
 * email and the property address are not secrets and are shown so the owner knows exactly what to paste where.
 */

export type GscProblemKind =
  | "missing"
  | "bad_key"
  | "bad_email"
  | "bad_site"
  | "key_rejected"
  | "api_disabled"
  | "no_access"
  | "not_found"
  | "quota"
  | "timeout"
  | "unavailable"
  | "unknown";

export interface GscProblem {
  kind: GscProblemKind;
  /** A few words for the panel heading. */
  title: string;
  /** One or two sentences: what is wrong. */
  message: string;
  /** What to do next, in order. */
  steps: string[];
  /** Only for "missing": the variable names (never values). */
  missing?: string[];
  /** A page that fixes it (Google Cloud or Search Console). */
  link?: { href: string; label: string };
}

/** Thrown inside the connector; its message and problem are safe to show on the page. */
export class GscError extends Error {
  readonly problem: GscProblem;
  constructor(problem: GscProblem) {
    super(problem.message);
    this.name = "GscError";
    this.problem = problem;
  }
}

/** What the page knows about the setup, for wording. Neither value is a secret. */
export interface GscContext {
  siteUrl?: string | null;
  clientEmail?: string | null;
}

export const SEARCH_CONSOLE_HOME = "https://search.google.com/search-console";
const REDEPLOY = "Redeploy in Vercel (Deployments, the latest one, Redeploy): changed variables only reach the app after a new deployment.";

/** "domain" for sc-domain:example.com, "url-prefix" for https://example.com/. */
export function siteUrlKind(siteUrl: string): "domain" | "url-prefix" {
  return siteUrl.startsWith("sc-domain:") ? "domain" : "url-prefix";
}

/** The host a property covers: "example.com" for both sc-domain:example.com and https://www.example.com/. */
export function siteHost(siteUrl: string): string {
  if (siteUrl.startsWith("sc-domain:")) return siteUrl.slice("sc-domain:".length).toLowerCase();
  try {
    return new URL(siteUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return siteUrl.toLowerCase();
  }
}

function describeConfigured(siteUrl: string): string {
  return siteUrlKind(siteUrl) === "domain"
    ? `GSC_SITE_URL is set to "${siteUrl}", the form for a Domain property.`
    : `GSC_SITE_URL is set to "${siteUrl}", the form for a URL-prefix property.`;
}

const FORMS =
  "Use sc-domain:example.com for a Domain property (it covers every address on the domain), or the exact address with " +
  "https and a final slash, like https://example.com/, for a URL-prefix property. Search Console shows which kind you have " +
  "in the property picker.";

export function missingProblem(missing: string[]): GscProblem {
  const list = missing.join(", ");
  return {
    kind: "missing",
    title: "Search Console isn't connected",
    message: `${missing.length === 1 ? "This Vercel variable is" : "These Vercel variables are"} missing: ${list}.`,
    steps: [
      `Add ${list} in Vercel (Project, Settings, Environment Variables) for Production.`,
      REDEPLOY,
      "The README section \"Google Search Console\" explains where each value comes from.",
    ],
    missing,
  };
}

export function badKeyProblem(): GscProblem {
  return {
    kind: "bad_key",
    title: "The private key can't be read",
    message: "The private key in Vercel isn't a valid key: paste the whole key including the BEGIN and END lines.",
    steps: [
      "Open the service account's JSON key file and copy the private_key value: everything from -----BEGIN PRIVATE KEY----- to -----END PRIVATE KEY-----.",
      "Paste it as GSC_PRIVATE_KEY in Vercel. Pasting the whole JSON file also works.",
      REDEPLOY,
    ],
  };
}

export function badEmailProblem(): GscProblem {
  return {
    kind: "bad_email",
    title: "The service account email doesn't look right",
    message: "GSC_CLIENT_EMAIL should be the service account's email address, which ends in .iam.gserviceaccount.com.",
    steps: ["Copy client_email from the service account's JSON key file into GSC_CLIENT_EMAIL in Vercel.", REDEPLOY],
  };
}

export function badSiteProblem(siteUrl: string): GscProblem {
  const host = siteUrl.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  return {
    kind: "bad_site",
    title: "The property address isn't in a form Google accepts",
    message: `GSC_SITE_URL is "${siteUrl}", which isn't a Search Console property address. ${FORMS}`,
    steps: [
      host && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)
        ? `For a Domain property set GSC_SITE_URL to sc-domain:${host.toLowerCase()}.`
        : "Set GSC_SITE_URL to the property exactly as Search Console names it.",
      REDEPLOY,
    ],
  };
}

export type KeyRejection = "clock" | "key";

export function keyRejectedProblem(cause: KeyRejection, ctx: GscContext = {}): GscProblem {
  if (cause === "clock") {
    return {
      kind: "key_rejected",
      title: "Google rejected the sign-in",
      message:
        "Google refused the service account sign-in because the time on the server looked wrong. This is rare on Vercel and usually passes.",
      steps: ["Wait a minute and press Refresh.", "If it keeps happening, redeploy so a fresh server answers."],
    };
  }
  return {
    kind: "key_rejected",
    title: "Google rejected the key",
    message:
      "Google didn't accept the service account key. It was probably deleted or replaced in Google Cloud, or GSC_CLIENT_EMAIL" +
      " belongs to a different service account than the key.",
    steps: [
      `In Google Cloud console, open IAM and admin, Service accounts${ctx.clientEmail ? `, ${ctx.clientEmail}` : ""}, Keys, and check the key still exists.`,
      "If not, add a new JSON key and copy its private_key into GSC_PRIVATE_KEY (and its client_email into GSC_CLIENT_EMAIL).",
      REDEPLOY,
    ],
    link: { href: "https://console.cloud.google.com/iam-admin/serviceaccounts", label: "Open service accounts" },
  };
}

export function apiDisabledProblem(projectNumber?: string | null): GscProblem {
  const project = projectNumber && /^\d{1,20}$/.test(projectNumber) ? projectNumber : null;
  return {
    kind: "api_disabled",
    title: "The Search Console API is switched off",
    message: `The Google Search Console API isn't enabled in the Google Cloud project that owns the service account${project ? ` (project ${project})` : ""}.`,
    steps: [
      "In Google Cloud console, pick the project the service account belongs to, open APIs and services, Library, search for \"Google Search Console API\" and press Enable.",
      "Wait two or three minutes, then press Refresh here.",
    ],
    link: {
      href: `https://console.cloud.google.com/apis/library/searchconsole.googleapis.com${project ? `?project=${project}` : ""}`,
      label: "Enable the Google Search Console API",
    },
  };
}

export function noAccessProblem(ctx: GscContext, unverified = false): GscProblem {
  const email = ctx.clientEmail || "the GSC_CLIENT_EMAIL address";
  return {
    kind: "no_access",
    title: "The service account isn't a user on the property",
    message: unverified
      ? `Search Console knows the service account, but the property ${ctx.siteUrl ? `"${ctx.siteUrl}" ` : ""}isn't verified, so it can't read data.`
      : `Google says ${email} can't see ${ctx.siteUrl ? `"${ctx.siteUrl}"` : "the property"}. The service account has to be added as a user on the property.`,
    steps: unverified
      ? ["Finish verifying the property in Search Console (Settings, Ownership verification), then press Refresh."]
      : [
          `In Search Console, open the property${ctx.siteUrl ? ` ${ctx.siteUrl}` : ""}, then Settings, Users and permissions, Add user.`,
          `Enter ${email} and choose Restricted (reading is all the hub needs), then Add.`,
          "Press Refresh here. It can take a minute to apply.",
        ],
    link: { href: SEARCH_CONSOLE_HOME, label: "Open Search Console" },
  };
}

/** `visible` lists properties the service account can see on the same host, in another form. */
export function notFoundProblem(ctx: GscContext, visible: string[] = []): GscProblem {
  const configured = ctx.siteUrl ? describeConfigured(ctx.siteUrl) : "";
  const match = visible[0];
  return {
    kind: "not_found",
    title: "Search Console has no property by that name",
    message: `${configured} The service account can't find that property. ${FORMS}`.trim(),
    steps: match
      ? [`The service account can see "${match}". Set GSC_SITE_URL to exactly that.`, REDEPLOY]
      : [
          "In Search Console, open the property picker and copy the property name exactly as shown.",
          "Set GSC_SITE_URL to it in the right form (sc-domain:… for a Domain property, https://…/ for a URL-prefix property).",
          REDEPLOY,
        ],
    link: { href: SEARCH_CONSOLE_HOME, label: "Open Search Console" },
  };
}

export function quotaProblem(): GscProblem {
  return {
    kind: "quota",
    title: "Google's request limit was reached",
    message: "Google is limiting Search Console requests for now. Numbers are cached for an hour, so this clears on its own.",
    steps: ["Wait a few minutes, then press Refresh."],
  };
}

export function timeoutProblem(): GscProblem {
  return { kind: "timeout", title: "Google took too long to answer", message: "Search Console didn't answer in time.", steps: ["Press Refresh to try again."] };
}

export function unavailableProblem(): GscProblem {
  return {
    kind: "unavailable",
    title: "Couldn't reach Google",
    message: "Search Console didn't respond properly. This is usually brief.",
    steps: ["Press Refresh in a minute."],
  };
}

export function unknownProblem(status?: number): GscProblem {
  return {
    kind: "unknown",
    title: "Search Console returned an error",
    message: `Google returned an error${status ? ` (${status})` : ""} the hub doesn't recognise.`,
    steps: ["Press Refresh. If it keeps happening, check the property in Search Console and the three GSC_ variables in Vercel."],
  };
}

/** The OAuth token endpoint's error body: {"error":"invalid_grant","error_description":"…"}. */
export interface TokenErrorBody {
  error?: unknown;
  error_description?: unknown;
}

/**
 * Token endpoint failure to a problem. invalid_grant covers a deleted, disabled or mismatched key ("Invalid JWT
 * Signature", "account not found") and a skewed clock ("Token must be a short-lived token … in a reasonable
 * timeframe"). invalid_client / unauthorized_client mean the account itself isn't accepted.
 */
export function mapTokenError(status: number, body: TokenErrorBody | null, ctx: GscContext = {}): GscProblem {
  const code = typeof body?.error === "string" ? body.error : "";
  const desc = typeof body?.error_description === "string" ? body.error_description.toLowerCase() : "";
  if (code === "invalid_grant") {
    if (/short-lived|reasonable timeframe/.test(desc) && !/signature/.test(desc)) return keyRejectedProblem("clock", ctx);
    return keyRejectedProblem("key", ctx);
  }
  if (code === "invalid_client" || code === "unauthorized_client" || code === "access_denied") return keyRejectedProblem("key", ctx);
  if (status === 429) return quotaProblem();
  if (status >= 500) return unavailableProblem();
  if (status === 400 || status === 401) return keyRejectedProblem("key", ctx);
  return unknownProblem(status);
}

/** Google API error body: {"error":{"code":403,"status":"PERMISSION_DENIED","message":"…","errors":[{"reason":"…"}],"details":[…]}}. */
export interface ApiErrorBody {
  error?: {
    code?: unknown;
    status?: unknown;
    message?: unknown;
    errors?: unknown;
    details?: unknown;
  };
}

/** Every `reason` in errors[] and details[] (ErrorInfo), lower-cased. */
export function errorReasons(body: ApiErrorBody | null): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === "string" && v) out.push(v.toLowerCase());
  };
  const e = body?.error;
  if (!e) return out;
  add(e.status);
  for (const list of [e.errors, e.details]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) if (item && typeof item === "object") add((item as { reason?: unknown }).reason);
  }
  return out;
}

/** The Google Cloud project number in an "API not enabled" error, when present (it is not a secret). */
export function projectNumberFrom(body: ApiErrorBody | null): string | null {
  const e = body?.error;
  if (!e) return null;
  if (Array.isArray(e.details)) {
    for (const d of e.details) {
      const consumer = (d as { metadata?: { consumer?: unknown } } | null)?.metadata?.consumer;
      const m = typeof consumer === "string" ? /^projects\/(\d{1,20})$/.exec(consumer) : null;
      if (m) return m[1];
    }
  }
  const msg = typeof e.message === "string" ? e.message : "";
  const m = /project[s]?[ /](\d{1,20})\b/i.exec(msg);
  return m ? m[1] : null;
}

/**
 * Search Console API failure to a problem. 403 is overloaded: accessNotConfigured / SERVICE_DISABLED is the API
 * switched off; quotaExceeded / rateLimitExceeded is the quota; anything else is "no permission on the site"
 * (which Google also returns for a property that doesn't exist; the caller checks the sites list to tell them
 * apart).
 */
export function mapApiError(status: number, body: ApiErrorBody | null, ctx: GscContext = {}): GscProblem {
  const reasons = errorReasons(body);
  const msg = typeof body?.error?.message === "string" ? body.error.message.toLowerCase() : "";
  const has = (...r: string[]) => r.some((x) => reasons.includes(x.toLowerCase()));
  if (has("accessNotConfigured", "SERVICE_DISABLED") || /has not been used in project|it is disabled|api.*not.*enabled/.test(msg)) {
    return apiDisabledProblem(projectNumberFrom(body));
  }
  if (status === 429 || has("quotaExceeded", "rateLimitExceeded", "userRateLimitExceeded", "RESOURCE_EXHAUSTED", "RATE_LIMIT_EXCEEDED")) {
    return quotaProblem();
  }
  if (status === 401) return keyRejectedProblem("key", ctx);
  if (status === 403) return noAccessProblem(ctx);
  if (status === 404) return notFoundProblem(ctx);
  if (status === 400 && /site|url/.test(msg)) return notFoundProblem(ctx);
  if (status >= 500) return unavailableProblem();
  return unknownProblem(status);
}
