/**
 * Running inside the Shopify admin (an iframe on admin.shopify.com). There the browser only sends cookies that
 * are SameSite=None; Secure, and (with third-party cookies blocked) only partitioned ones (CHIPS), stored per
 * top-level site. So in the embedded context the Supabase auth cookies are written with those attributes, and
 * a small marker cookie (itself partitioned) keeps later requests from the frame (server actions, route
 * handlers, the proxy's token refresh) on the same attributes. Top-level use keeps today's Lax cookies.
 *
 * Pure helpers only: the proxy and the server Supabase client decide with them.
 */
import type { CookieOptions } from "@supabase/ssr";
import { normalizeShopDomain } from "@/lib/metrics/shopify-parse";

export const EMBED_COOKIE = "htg_embed";

const YEAR_ISH = 400 * 24 * 60 * 60;

/** Attributes for the marker cookie. JS-readable so the login page can tell whether the browser kept it. */
export const EMBED_MARKER_OPTIONS = {
  path: "/",
  sameSite: "none",
  secure: true,
  partitioned: true,
  httpOnly: false,
  maxAge: YEAR_ISH,
} as const;

/** Merged by @supabase/ssr into every auth cookie it sets or clears while embedded. */
export const EMBED_AUTH_COOKIE_OPTIONS: CookieOptions = { sameSite: "none", secure: true, partitioned: true };

export function authCookieOptions(embedded: boolean): CookieOptions | undefined {
  return embedded ? EMBED_AUTH_COOKIE_OPTIONS : undefined;
}

/** Query params Shopify adds when it opens an app's URL inside the admin. */
export function hasShopifyEmbedParams(params: URLSearchParams): boolean {
  return params.get("embedded") === "1" || (params.has("shop") && params.has("host"));
}

/**
 * Embedded when the marker is already set, when this is a document loading in a frame, or when the URL carries
 * Shopify's embed params (browsers without Sec-Fetch headers).
 */
export function isEmbeddedRequest(input: { marker: string | undefined; secFetchDest: string | null; params: URLSearchParams }): boolean {
  if (input.marker === "1") return true;
  if (input.secFetchDest === "iframe" || input.secFetchDest === "frame") return true;
  return hasShopifyEmbedParams(input.params);
}

/**
 * Who may frame the hub: itself, the Shopify admin, and the store's own admin host. `extra` (space-separated
 * origins from FRAME_ANCESTORS_EXTRA) is for a staging admin or the end-to-end tests' parent page.
 */
export function frameAncestors(shopDomain: string | undefined, extra?: string): string {
  const list = ["'self'", "https://admin.shopify.com"];
  const shop = normalizeShopDomain(shopDomain ?? "");
  if (shop && /^[a-z0-9.-]+$/.test(shop)) list.push(`https://${shop}`);
  for (const o of (extra ?? "").split(/\s+/)) {
    if (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o)) list.push(o);
  }
  return `frame-ancestors ${[...new Set(list)].join(" ")}`;
}

/**
 * Cross-site request check for state-changing API calls: with SameSite=None cookies in the embedded context,
 * the browser would attach the session to a POST from any site. Rejects when an Origin header is present and its
 * host differs from the host the request was sent to.
 */
export function isCrossOrigin(method: string, origin: string | null, host: string | null): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return false;
  if (!origin) return false;
  if (origin === "null") return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return true;
  }
  return !host || originHost.toLowerCase() !== host.split(",")[0].trim().toLowerCase();
}
