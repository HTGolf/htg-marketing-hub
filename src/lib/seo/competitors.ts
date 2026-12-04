/**
 * Competitor grading: other websites the team adds, crawled with the same audit as the store. Pure helpers only
 * (address checks and the crawl settings for a competitor). Nothing here fetches anything.
 *
 * Every rule in url-safety.ts applies to a competitor exactly as to our own store (public https sites only, no
 * private addresses, same-origin redirects only, robots.txt obeyed). The storefront password is never used: the
 * step route runs competitor crawls with `storefront: false`.
 */
import { allowLocal, readMaxPages, readStepMs, type SeoConfig } from "./config";
import { checkUrlShape } from "./url-safety";

export const MAX_COMPETITORS = 10;
/** Runs kept per competitor (older ones are deleted when a run finishes). */
export const KEEP_COMPETITOR_RUNS = 3;
export const COMPETITOR_SETUP_MESSAGE = "Competitor grading isn't set up yet. Run migration 0013 in Supabase.";

type Env = Record<string, string | undefined>;
type Cfg = Extract<SeoConfig, { ok: true }>;

export type CompetitorUrl = { ok: true; siteUrl: string; host: string } | { ok: false; error: string };

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");

/**
 * The home page address for a site the team typed: "titleist.com", "www.titleist.com/wedges" or a full https
 * address all become "https://www.titleist.com/" style origins. Refuses our own store (it is already graded).
 */
export function normalizeCompetitorUrl(raw: string, opts: { ownSiteUrl?: string | null; env?: Env } = {}): CompetitorUrl {
  const text = raw.trim();
  if (!text) return { ok: false, error: "Enter the website's address." };
  if (text.length > 300) return { ok: false, error: "That address is too long." };
  const local = allowLocal(opts.env ?? process.env);
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  const shape = checkUrlShape(withScheme, { allowLocal: local });
  if (!shape.ok) return { ok: false, error: `That address can't be graded: ${shape.reason}.` };
  const host = shape.url.hostname.toLowerCase();
  if (!local && !host.includes(".")) return { ok: false, error: "Enter a full website address, like titleist.com." };
  if (opts.ownSiteUrl) {
    try {
      const own = new URL(opts.ownSiteUrl);
      if (bareHost(own.hostname) === bareHost(host) && own.port === shape.url.port) {
        return { ok: false, error: "That's our own store. It is graded on the Site audit tab." };
      }
    } catch {
      /* no own site to compare with */
    }
  }
  return { ok: true, siteUrl: `${shape.url.origin}/`, host };
}

/** A readable default name from the address: "www.titleist.com" -> "Titleist". */
export function nameFromHost(host: string): string {
  const parts = bareHost(host).split(".");
  const main = parts.length > 1 ? parts[parts.length - 2] : parts[0];
  const word = main === "co" && parts.length > 2 ? parts[parts.length - 3] : main;
  return (word.charAt(0).toUpperCase() + word.slice(1)).slice(0, 80) || host;
}

/**
 * Crawl settings for one competitor: the same page limit and step length as our own audit, so the two scores
 * are measured the same way.
 */
export function competitorConfig(siteUrl: string, env: Env = process.env): SeoConfig {
  const local = allowLocal(env);
  const shape = checkUrlShape(siteUrl, { allowLocal: local });
  if (!shape.ok) return { ok: false, reason: "invalid", message: `This competitor's address isn't usable: ${shape.reason}` };
  const url = shape.url;
  const cfg: Cfg = {
    ok: true,
    siteUrl: `${url.origin}/`,
    origin: url.origin,
    host: url.hostname,
    maxPages: readMaxPages(env),
    allowLocal: local,
    stepMs: readStepMs(env),
  };
  return cfg;
}
