/**
 * SEO area settings, all from environment variables. Nothing here fetches anything.
 *
 * SEO_SITE_URL    the storefront to audit, https only (e.g. https://www.example.com)
 * SEO_MAX_PAGES   pages per audit, default 40, never more than 150
 * SEO_STEP_SECONDS seconds of crawling per request, default 30 (2 to 30). Lower it only if the host's function
 *                 time limit is shorter than about 45 seconds.
 * SEO_STOREFRONT_PASSWORD optional, server only: the Shopify storefront password, while the store isn't launched.
 *                 Read per step by storefront.ts (never part of this config object, never stored or shown).
 * SEO_ALLOW_LOCAL test-only: "1" lets the audit and link checks reach 127.0.0.1/localhost (also over http)
 *                 so the end-to-end tests can use a mock site. Never set it in production.
 */
import { checkUrlShape } from "./url-safety";

export const DEFAULT_MAX_PAGES = 40;
export const HARD_MAX_PAGES = 150;

export const DEFAULT_STEP_SECONDS = 30;

export type SeoConfig =
  | { ok: true; siteUrl: string; origin: string; host: string; maxPages: number; allowLocal: boolean; stepMs: number }
  | { ok: false; reason: "missing" | "invalid"; message: string };

type Env = Record<string, string | undefined>;

export function allowLocal(env: Env = process.env): boolean {
  return env.SEO_ALLOW_LOCAL === "1";
}

export function readMaxPages(env: Env = process.env): number {
  const n = Number.parseInt(env.SEO_MAX_PAGES ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_MAX_PAGES;
  return Math.min(n, HARD_MAX_PAGES);
}

export function readStepMs(env: Env = process.env): number {
  const n = Number.parseInt(env.SEO_STEP_SECONDS ?? "", 10);
  const secs = Number.isFinite(n) ? Math.min(DEFAULT_STEP_SECONDS, Math.max(2, n)) : DEFAULT_STEP_SECONDS;
  return secs * 1000;
}

export function readSeoConfig(env: Env = process.env): SeoConfig {
  const raw = env.SEO_SITE_URL?.trim();
  if (!raw) {
    return { ok: false, reason: "missing", message: "Add SEO_SITE_URL in Vercel (your store's https address) and redeploy." };
  }
  const local = allowLocal(env);
  const shape = checkUrlShape(raw, { allowLocal: local });
  if (!shape.ok) {
    return { ok: false, reason: "invalid", message: `SEO_SITE_URL isn't usable: ${shape.reason}` };
  }
  const url = shape.url;
  return {
    ok: true,
    siteUrl: `${url.origin}/`,
    origin: url.origin,
    host: url.hostname,
    maxPages: readMaxPages(env),
    allowLocal: local,
    stepMs: readStepMs(env),
  };
}
