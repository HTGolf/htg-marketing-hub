/**
 * Pre-launch audits: signing in past Shopify's storefront password, the way a visitor does.
 *
 * Shopify's password page is the theme's password template, which holds `{% form 'storefront_password' %}` with
 * an `<input type="password" name="password">` (shopify.dev, themes, templates, password). The form tag renders
 * hidden `form_type=storefront_password` and `utf8=✓` fields and posts to /password. On success Shopify sets a
 * session cookie (historically `storefront_digest`; reportedly folded into `_shopify_essential` more recently) and
 * redirects. We don't depend on any cookie name: we keep whatever the store sets and then simply check whether
 * the home page still shows the password page.
 *
 * Safety (on top of every rule in url-safety.ts, which applies to each request here too):
 * - the password is read from SEO_STOREFRONT_PASSWORD on the server only, per step, and kept in memory only; it
 *   is never stored, logged, put in an error or returned
 * - it is posted once, to `${origin}/password` on the configured origin, and the redirect that answers the post
 *   is never followed (its target is never requested)
 * - cookies live in a CookieJar bound to the configured origin; they are never sent anywhere else
 */
import type { SeoConfig } from "./config";
import type { StopCode } from "./storefront-messages";
import { CookieJar, safeFetch, type Lookup, type SafeFetchOptions } from "./url-safety";

export { STOP_MESSAGES, stopCodeOf, type StopCode } from "./storefront-messages";

type Cfg = Extract<SeoConfig, { ok: true }>;

type Env = Record<string, string | undefined>;

/** The storefront password, or null when it isn't set. Server only. */
export function readStorefrontPassword(env: Env = process.env): string | null {
  const v = env.SEO_STOREFRONT_PASSWORD;
  return v && v.trim() ? v : null;
}

/** True when a response is Shopify's storefront password page. */
export function isPasswordPage(finalUrl: string, body: string | null): boolean {
  try {
    if (new URL(finalUrl).pathname.replace(/\/$/, "") === "/password") return true;
  } catch {
    /* fall through */
  }
  if (!body) return false;
  return /<input\b[^>]*\bvalue\s*=\s*["']?storefront_password\b/i.test(body) || /<input\b[^>]*\bname\s*=\s*["']?form_type["']?[^>]*storefront_password/i.test(body);
}

export type StorefrontAccess =
  /** No password page: audit exactly as before, with no cookies. */
  | { kind: "open" }
  | { kind: "signed_in"; jar: CookieJar }
  | { kind: "stop"; code: StopCode };

export interface AccessDeps {
  fetchImpl?: typeof fetch;
  lookup?: Lookup;
  timeoutMs?: number;
  /** Overrides SEO_STOREFRONT_PASSWORD (tests). `null` means not set. */
  password?: string | null;
}

/**
 * Checks the home page and, if it is the password page, signs in. Never throws, never logs the password.
 * Requests: GET / (follows same-origin redirects, collects cookies), POST /password (redirect not followed),
 * GET / again to confirm.
 */
export async function checkStorefrontAccess(cfg: Cfg, deps: AccessDeps = {}): Promise<StorefrontAccess> {
  const jar = new CookieJar(cfg.origin);
  const base: SafeFetchOptions = {
    allowLocal: cfg.allowLocal,
    sameOrigin: cfg.origin,
    fetchImpl: deps.fetchImpl,
    lookup: deps.lookup,
    timeoutMs: deps.timeoutMs,
    cookies: jar,
    accept: ["text/html", "application/xhtml+xml"],
  };
  const home = await safeFetch(cfg.siteUrl, base);
  // A home page we can't load, or one that leaves the site, is left to the audit to report as it always has.
  if (!home.ok || !isPasswordPage(home.finalUrl, home.body)) return { kind: "open" };

  const password = deps.password === undefined ? readStorefrontPassword() : deps.password;
  if (!password) return { kind: "stop", code: "password_needed" };

  const post = await safeFetch(`${cfg.origin}/password`, {
    ...base,
    method: "POST",
    form: { form_type: "storefront_password", utf8: "✓", password },
    followRedirects: false,
    accept: [],
  });
  if (!post.ok || post.status === 429 || post.status >= 500) return { kind: "stop", code: "sign_in_failed" };

  const again = await safeFetch(cfg.siteUrl, base);
  if (!again.ok) return { kind: "stop", code: "sign_in_failed" };
  if (isPasswordPage(again.finalUrl, again.body)) return { kind: "stop", code: "password_rejected" };
  return { kind: "signed_in", jar };
}
