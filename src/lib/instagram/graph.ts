/**
 * Instagram API with Facebook Login, on the Graph API host (META_API_BASE_URL overrides it for the end-to-end
 * mocks). Discovery of the Page and Instagram account from the token is cached per server instance. Tokens go in
 * the query string (GET) or the form body (POST) as documented; URLs and bodies are never logged.
 */
import { META_API_VERSION } from "@/lib/metrics/meta-parse";
import {
  type GraphArea,
  instagramErrorMessage,
  parseContainerStatus,
  parseQuota,
  pickAccount,
  readInstagramConfig,
  safePicture,
  type ContainerStatus,
  type GraphErrorBody,
  type InstagramConfig,
} from "./graph-parse";
import type { IgAccount, InstagramConnection, PublishQuota } from "./types";

const TIMEOUT_MS = 20_000;

/** A Graph call that failed, with a plain-English message. `subcode` is kept for decisions, never shown raw. */
export class InstagramApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    readonly subcode: number | null,
  ) {
    super(message);
    this.name = "InstagramApiError";
  }
}

export interface GraphClient {
  get<T>(path: string, params?: Record<string, string>): Promise<T>;
  post<T>(path: string, params: Record<string, string>): Promise<T>;
}

/** `area` picks the permission wording of errors (publishing, messages or comments). */
export function graphClient(config: InstagramConfig, area: GraphArea = "publish"): GraphClient {
  async function call<T>(method: "GET" | "POST", path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(`${config.baseUrl}/${META_API_VERSION}/${path}`);
    let init: RequestInit = { method, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) };
    if (method === "GET") {
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      url.searchParams.set("access_token", config.token);
    } else {
      const body = new URLSearchParams(params);
      body.set("access_token", config.token);
      init = { ...init, body, headers: { "Content-Type": "application/x-www-form-urlencoded" } };
    }
    let res: Response;
    try {
      res = await fetch(url, init);
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new InstagramApiError(timeout ? "Instagram took too long to answer." : "Couldn't reach Instagram.", 0, null, null);
    }
    const body = (await res.json().catch(() => null)) as (T & { error?: GraphErrorBody }) | null;
    if (!res.ok || !body || body.error) {
      const err = body?.error;
      console.error(`[instagram] graph error: ${area} ${method} status=${res.status} code=${err?.code ?? "none"} subcode=${err?.error_subcode ?? "none"}`);
      throw new InstagramApiError(instagramErrorMessage(res.status, err, area), res.status, err?.code ?? null, err?.error_subcode ?? null);
    }
    return body;
  }
  return {
    get: (path, params = {}) => call("GET", path, params),
    post: (path, params) => call("POST", path, params),
  };
}

// ---------------------------------------------------------------- discovery (cached)

const ACCOUNT_TTL_MS = 10 * 60_000;
const ERROR_TTL_MS = 60_000;
const QUOTA_TTL_MS = 60_000;
type Cached<T> = { at: number; key: string; value: T };
let accountCache: Cached<{ ok: true; account: IgAccount } | { ok: false; reason: string }> | null = null;
let quotaCache: Cached<PublishQuota> | null = null;

const cacheKey = (c: InstagramConfig) => `${c.baseUrl}|${c.pageId}|${c.igUserId}|${c.token.length}|${c.token.slice(-6)}`;

/** Forgets the cached account and quota (after a publish, and in tests). */
export function resetInstagramCache() {
  accountCache = null;
  quotaCache = null;
}

/**
 * The Instagram business account the token publishes to: META_IG_USER_ID when set, otherwise found through the
 * Pages the token can see (/me/accounts), optionally narrowed by META_PAGE_ID.
 */
export async function discoverAccount(config: InstagramConfig, client = graphClient(config), now = Date.now()): Promise<{ ok: true; account: IgAccount } | { ok: false; reason: string }> {
  const key = cacheKey(config);
  if (accountCache && accountCache.key === key && now - accountCache.at < (accountCache.value.ok ? ACCOUNT_TTL_MS : ERROR_TTL_MS)) {
    return accountCache.value;
  }
  let value: { ok: true; account: IgAccount } | { ok: false; reason: string };
  try {
    if (config.igUserId) {
      const ig = await client.get<{ id?: string; username?: string; profile_picture_url?: string }>(config.igUserId, {
        fields: "id,username,profile_picture_url",
      });
      value = {
        ok: true,
        account: { igUserId: String(ig.id ?? config.igUserId), username: ig.username?.trim() || "instagram", pictureUrl: safePicture(ig.profile_picture_url), pageId: config.pageId, pageName: null },
      };
    } else {
      const page = await client.get<Parameters<typeof pickAccount>[0]>("me/accounts", {
        fields: "id,name,instagram_business_account{id,username,profile_picture_url}",
        limit: "100",
      });
      value = pickAccount(page, config.pageId);
    }
  } catch (e) {
    value = { ok: false, reason: e instanceof InstagramApiError ? e.message : "Couldn't reach Instagram." };
  }
  accountCache = { at: now, key, value };
  return value;
}

export async function publishingQuota(client: GraphClient, igUserId: string, fresh = false, now = Date.now()): Promise<PublishQuota> {
  if (!fresh && quotaCache && quotaCache.key === igUserId && now - quotaCache.at < QUOTA_TTL_MS) return quotaCache.value;
  const body = await client.get<unknown>(`${igUserId}/content_publishing_limit`, { fields: "quota_usage,config" });
  const quota = parseQuota(body);
  if (!quota) throw new InstagramApiError("Instagram's publishing limit couldn't be read.", 200, null, null);
  quotaCache = { at: now, key: igUserId, value: quota };
  return quota;
}

/**
 * Connection state for the pages: not configured, an error (with the reason), or connected with the account and
 * how much of the daily publishing limit is used. Reading the limit also proves the token may publish.
 */
export async function instagramConnection(env: Record<string, string | undefined> = process.env): Promise<InstagramConnection> {
  const cfg = readInstagramConfig(env);
  if (!cfg.ok) return { status: "not_configured", reason: cfg.reason };
  const client = graphClient(cfg.config);
  const found = await discoverAccount(cfg.config, client);
  if (!found.ok) return { status: "error", reason: found.reason };
  try {
    const quota = await publishingQuota(client, found.account.igUserId);
    return { status: "connected", account: found.account, quota, quotaError: null };
  } catch (e) {
    const reason = e instanceof InstagramApiError ? e.message : "Instagram's publishing limit couldn't be read.";
    // Without the publishing permission the limit call is refused: that is "can't publish", not connected.
    if (e instanceof InstagramApiError && (e.code === 10 || e.code === 190 || (e.code !== null && e.code >= 200 && e.code < 300))) {
      return { status: "error", reason };
    }
    return { status: "connected", account: found.account, quota: null, quotaError: reason };
  }
}

// ---------------------------------------------------------------- containers and publishing

export async function createImageContainer(client: GraphClient, igUserId: string, imageUrl: string, opts: { caption?: string; carouselItem?: boolean }): Promise<string> {
  const params: Record<string, string> = { image_url: imageUrl };
  if (opts.carouselItem) params.is_carousel_item = "true";
  else if (opts.caption) params.caption = opts.caption;
  const body = await client.post<{ id?: string }>(`${igUserId}/media`, params);
  if (!body.id) throw new InstagramApiError("Instagram didn't return an upload id.", 200, null, null);
  return String(body.id);
}

export async function createCarouselContainer(client: GraphClient, igUserId: string, children: string[], caption: string): Promise<string> {
  const params: Record<string, string> = { media_type: "CAROUSEL", children: children.join(",") };
  if (caption) params.caption = caption;
  const body = await client.post<{ id?: string }>(`${igUserId}/media`, params);
  if (!body.id) throw new InstagramApiError("Instagram didn't return an upload id.", 200, null, null);
  return String(body.id);
}

export async function containerStatus(client: GraphClient, containerId: string): Promise<{ code: ContainerStatus | null; status: string | null }> {
  return parseContainerStatus(await client.get<unknown>(containerId, { fields: "status_code,status" }));
}

export async function publishContainer(client: GraphClient, igUserId: string, containerId: string): Promise<string> {
  const body = await client.post<{ id?: string }>(`${igUserId}/media_publish`, { creation_id: containerId });
  if (!body.id) throw new InstagramApiError("Instagram didn't confirm the post.", 200, null, null);
  return String(body.id);
}

export async function mediaPermalink(client: GraphClient, mediaId: string): Promise<string | null> {
  try {
    const body = await client.get<{ permalink?: string }>(mediaId, { fields: "permalink" });
    return safePicture(body.permalink);
  } catch {
    return null;
  }
}
