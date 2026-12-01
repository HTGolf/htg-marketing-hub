/**
 * SEO area settings, all from environment variables. Nothing here fetches anything.
 *
 * SEO_SITE_URL    the storefront to audit, https only (e.g. https://www.example.com)
 * SEO_MAX_PAGES   pages per audit, default 40, never more than 150
 * SEO_ALLOW_LOCAL test-only: "1" lets the audit and link checks reach 127.0.0.1/localhost (also over http)
 *                 so the end-to-end tests can use a mock site. Never set it in production.
 */
import { checkUrlShape } from "./url-safety";

export const DEFAULT_MAX_PAGES = 40;
export const HARD_MAX_PAGES = 150;

export type SeoConfig =
  | { ok: true; siteUrl: string; origin: string; host: string; maxPages: number; allowLocal: boolean }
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
  };
}
