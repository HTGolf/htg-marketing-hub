/**
 * Google Search Console: the clean seam for a future connector. Nothing here talks to Google yet; the SEO page
 * shows "not connected" and lists the variables a connector would need. The hub never scrapes Google results.
 *
 * Planned connector (out of scope for now): a service account (GSC_CLIENT_EMAIL + GSC_PRIVATE_KEY) added as a
 * user on the Search Console property GSC_SITE_URL, reading the Search Analytics API (queries, pages, clicks,
 * impressions, CTR, position) server-side with the same caching rules as the Home numbers.
 */

export const GSC_ENV = ["GSC_SITE_URL", "GSC_CLIENT_EMAIL", "GSC_PRIVATE_KEY"] as const;

export interface SearchQueryRow {
  query: string;
  page: string | null;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export type SearchConsoleStatus =
  | { status: "not_connected"; missing: string[]; configured: boolean }
  | { status: "connected"; rows: SearchQueryRow[]; from: string; to: string };

export function searchConsoleEnv(env: Record<string, string | undefined> = process.env): { configured: boolean; missing: string[] } {
  const missing = GSC_ENV.filter((k) => !env[k]?.trim());
  return { configured: missing.length === 0, missing };
}

/**
 * Top search queries for a date range. Always "not connected" for now: even with the variables set there is no
 * connector yet, and the page says so.
 */
export async function getSearchPerformance(
  _range: { from: string; to: string },
  env: Record<string, string | undefined> = process.env,
): Promise<SearchConsoleStatus> {
  const { configured, missing } = searchConsoleEnv(env);
  return { status: "not_connected", missing, configured };
}
