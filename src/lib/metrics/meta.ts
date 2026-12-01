import {
  META_API_VERSION,
  adCandidates,
  buildMetaDays,
  metaErrorMessage,
  minSpendFor,
  rankTopAd,
  readMetaConfig,
  safeImageUrl,
  toTopAd,
  type InsightRow,
} from "./meta-parse";
import { summarizeMeta } from "./calc";
import { fetchWindows } from "./range";
import { SourceError } from "./source-error";
import type { ConnectionStatus, DateRange, MetaMetrics, SourceResult } from "./types";

const TIMEOUT_MS = 10_000;
const MAX_PAGES = 5;

interface GraphPage<T> {
  data?: T[];
  paging?: { cursors?: { after?: string }; next?: string };
}

/** GET on the Graph API. The token goes in the query string as documented; URLs are never logged. */
async function graphGet<T>(baseUrl: string, token: string, path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${baseUrl}/${META_API_VERSION}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new SourceError(timeout ? "Meta Ads took too long to answer." : "Couldn't reach Meta Ads.");
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: { code?: number; error_subcode?: number; type?: string } }) | null;
  if (!res.ok || !body || body.error) {
    console.error(`[metrics] meta error: status=${res.status} code=${body?.error?.code ?? "none"}`);
    throw new SourceError(metaErrorMessage(res.status, body?.error));
  }
  return body;
}

async function allPages<T>(baseUrl: string, token: string, path: string, params: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let after: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await graphGet<GraphPage<T>>(baseUrl, token, path, after ? { ...params, after } : params);
    out.push(...(page.data ?? []));
    after = page.paging?.next ? page.paging.cursors?.after : undefined;
    if (!after) break;
  }
  return out;
}

const DAILY_FIELDS = "spend,inline_link_clicks,actions,action_values,account_currency,date_start,date_stop";
const AD_FIELDS = "ad_id,ad_name,spend,inline_link_clicks,actions,action_values";

export async function fetchMetaMetrics(range: DateRange): Promise<MetaMetrics> {
  const cfg = readMetaConfig();
  if (!cfg.ok) throw new SourceError("Meta Ads isn't connected.");
  const { baseUrl, token, accountId } = cfg;
  const account = `act_${accountId}`;

  // Daily rows per window (one when the periods touch); ad-level totals for the current period only.
  const [dailyParts, ads] = await Promise.all([
    Promise.all(
      fetchWindows(range).map((w) =>
        allPages<InsightRow>(baseUrl, token, `${account}/insights`, {
          level: "account",
          fields: DAILY_FIELDS,
          time_range: JSON.stringify({ since: w.since, until: w.until }),
          time_increment: "1",
          limit: "200",
        }),
      ),
    ),
    allPages<InsightRow>(baseUrl, token, `${account}/insights`, {
      level: "ad",
      fields: AD_FIELDS,
      time_range: JSON.stringify({ since: range.start, until: range.end }),
      limit: "200",
    }),
  ]);
  const daily = dailyParts.flat();

  const { current, previous } = buildMetaDays(range, daily);
  const minSpend = minSpendFor(summarizeMeta(current).spend);
  const best = rankTopAd(adCandidates(ads), minSpend);

  let thumbnail: string | null = null;
  if (best) {
    try {
      const ad = await graphGet<{ creative?: { thumbnail_url?: string; image_url?: string } }>(baseUrl, token, best.id, {
        fields: "creative{thumbnail_url,image_url}",
        thumbnail_width: "600",
        thumbnail_height: "600",
      });
      thumbnail = safeImageUrl(ad.creative?.image_url) ?? safeImageUrl(ad.creative?.thumbnail_url);
    } catch {
      // The preview is optional; the ad still ranks without it.
      thumbnail = null;
    }
  }

  return {
    currency: daily.find((r) => r.account_currency)?.account_currency || "USD",
    current,
    previous,
    topAd: best ? toTopAd(best, accountId, thumbnail) : null,
    minSpend,
  };
}

export async function metaResult(
  range: DateRange,
  load: (r: DateRange) => Promise<{ data: MetaMetrics; fetchedAt: string }>,
): Promise<SourceResult<MetaMetrics>> {
  const cfg = readMetaConfig();
  if (!cfg.ok) return { status: "not_connected", missing: cfg.missing };
  try {
    const { data, fetchedAt } = await load(range);
    return { status: "ok", data, fetchedAt };
  } catch (e) {
    return { status: "error", message: e instanceof SourceError ? e.message : "Meta Ads numbers are unavailable right now." };
  }
}

export async function checkMeta(): Promise<ConnectionStatus> {
  const cfg = readMetaConfig();
  if (!cfg.ok) return { source: "meta", status: "not_connected", missing: cfg.missing };
  try {
    const acct = await graphGet<{ name?: string; currency?: string }>(cfg.baseUrl, cfg.token, `act_${cfg.accountId}`, {
      fields: "name,currency",
    });
    return { source: "meta", status: "connected", detail: acct.name ?? `act_${cfg.accountId}`, auth: "Access token" };
  } catch (e) {
    return { source: "meta", status: "error", message: e instanceof SourceError ? e.message : "Meta Ads didn't answer." };
  }
}
