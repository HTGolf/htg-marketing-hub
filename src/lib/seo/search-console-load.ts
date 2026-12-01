/**
 * Cached Search Console numbers for the Search and AI page. Cached for an hour per range and per property and
 * service account (the private key is never part of a cache key). Failures are not cached: the loader throws,
 * unstable_cache stores nothing, and the next visit tries again. Refresh busts the "gsc" tag.
 */
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { readGscConfig } from "./gsc-auth";
import { GscError, unavailableProblem } from "./gsc-errors";
import { resolveGscRange, type GscRange, type GscRangeKey } from "./gsc-data";
import { fetchSearchConsole, gscEndpoints, searchConsoleResult } from "./search-console";

export const GSC_CACHE_SECONDS = 3600;
export const GSC_CACHE_TAG = "gsc";

const cached = unstable_cache(
  // `account` only feeds the cache key; the config (with the key) is read again inside.
  async (range: GscRange, account: string) => {
    void account;
    const read = readGscConfig();
    if (!read.ok) throw new GscError(read.problem.kind === "missing" ? read.problem : unavailableProblem());
    return { data: await fetchSearchConsole(read.config, range, gscEndpoints()), fetchedAt: new Date().toISOString() };
  },
  ["gsc-v2"],
  { revalidate: GSC_CACHE_SECONDS, tags: [GSC_CACHE_TAG] },
);

/** Shared between parts of one request by React's cache(); arguments are plain strings so it matches. */
export const loadSearchConsole = cache(async (key: GscRangeKey, today: string) => {
  const range = resolveGscRange(key, today);
  return searchConsoleResult(range, (cfg, r) => cached(r, `${cfg.siteUrl}|${cfg.clientEmail}`));
});
