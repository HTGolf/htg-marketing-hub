/**
 * The Instagram inbox, server side: conversations and messages (Page access token, /{page-id}/conversations and
 * /{page-id}/messages) and recent posts with their comments (the system user token, like publishing). Everything
 * is read live from Meta when someone opens the inbox or presses Refresh, through a short in-memory cache per
 * server instance so page loads don't hammer the API. Nothing read here is written to the database.
 *
 * Sending a message, replying to a comment and hiding one are only ever called from the API routes behind an
 * explicit click by a signed-in person (see src/app/api/instagram/inbox). No cron or agent imports this.
 */
import { InstagramApiError, discoverAccount, graphClient, type GraphClient } from "./graph";
import { readInstagramConfig, type InstagramConfig } from "./graph-parse";
import {
  COMMENT_LIMIT,
  CONVERSATION_LIMIT,
  MEDIA_LIMIT,
  THREAD_MESSAGE_LIMIT,
  needsDetails,
  parseComments,
  parseConversations,
  parseMedia,
  parseThread,
  replyWindow,
  type ConversationSummary,
  type Me,
  type MediaWithComments,
  type Thread,
} from "./inbox-parse";
import type { IgAccount } from "./types";

/** How long a read is reused before Meta is asked again (Refresh skips it). */
export const INBOX_CACHE_SECONDS = 60;
/** Refresh within this long of the last read reuses it (a double click is one read). */
const MIN_REFRESH_MS = 5_000;
const PAGE_TOKEN_TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 60;

type Loaded<T> = { ok: true; data: T; fetchedAt: string } | { ok: false; reason: string };

// ---------------------------------------------------------------- cache (memory only, never the database)

/**
 * Kept on globalThis: Next bundles pages and route handlers separately, so a plain module variable would give
 * the Refresh route its own copy and it couldn't clear what the pages read.
 */
type InboxGlobal = {
  cache: Map<string, { at: number; value: unknown }>;
  pageToken: { key: string; at: number; value: { ok: true; pageId: string; token: string } | { ok: false; reason: string } } | null;
};
const shared = ((globalThis as { __htgInstagramInbox?: InboxGlobal }).__htgInstagramInbox ??= { cache: new Map(), pageToken: null });
const cache = shared.cache;

function cached<T>(key: string, fresh: boolean, now: number): Loaded<T> | null {
  const hit = cache.get(key);
  if (!hit) return null;
  const age = now - hit.at;
  if (age < (fresh ? MIN_REFRESH_MS : INBOX_CACHE_SECONDS * 1000)) return hit.value as Loaded<T>;
  return null;
}
function remember(key: string, value: unknown, now: number) {
  cache.set(key, { at: now, value });
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
}

/** Forgets everything read (Refresh, after a send, and in tests). Page tokens stay. */
export function clearInboxCache(prefix?: "conversations" | "thread" | "comments") {
  if (!prefix) return cache.clear();
  for (const k of [...cache.keys()]) if (k.startsWith(`${prefix}|`)) cache.delete(k);
}

// ---------------------------------------------------------------- account and Page token

export type InboxAccount =
  | { ok: true; config: InstagramConfig; account: IgAccount; me: Me; client: GraphClient }
  | { ok: false; reason: string; notConfigured: boolean };

/** The Instagram account (same discovery and cache as publishing) and a client for comments. */
export async function inboxAccount(env: Record<string, string | undefined> = process.env): Promise<InboxAccount> {
  const cfg = readInstagramConfig(env);
  if (!cfg.ok) return { ok: false, reason: cfg.reason.replace("can't post to Instagram", "can't read the Instagram inbox"), notConfigured: true };
  const found = await discoverAccount(cfg.config, graphClient(cfg.config));
  if (!found.ok) return { ok: false, reason: found.reason, notConfigured: false };
  return {
    ok: true,
    config: cfg.config,
    account: found.account,
    me: { igUserId: found.account.igUserId, username: found.account.username },
    client: graphClient(cfg.config, "comments"),
  };
}

/**
 * Messaging needs a Page access token (Meta's Instagram Messaging guide): GET /me/accounts with the system user
 * token returns each Page's access_token. The Page is the one linked to the Instagram account. The token is kept
 * in memory only and never leaves the server.
 */
export async function pageMessagingClient(a: Extract<InboxAccount, { ok: true }>, now = Date.now()): Promise<{ ok: true; pageId: string; client: GraphClient } | { ok: false; reason: string }> {
  const key = `${a.config.baseUrl}|${a.config.token.length}|${a.config.token.slice(-6)}|${a.account.igUserId}`;
  const hit = shared.pageToken;
  let value = hit && hit.key === key && now - hit.at < PAGE_TOKEN_TTL_MS ? hit.value : null;
  if (!value) {
    try {
      const body = await graphClient(a.config, "messages").get<{ data?: { id?: string; access_token?: string; instagram_business_account?: { id?: string } }[] }>("me/accounts", {
        fields: "id,access_token,instagram_business_account{id}",
        limit: "100",
      });
      const page = (body.data ?? []).find((p) => p.instagram_business_account?.id === a.account.igUserId || (a.account.pageId && p.id === a.account.pageId));
      if (!page?.id) value = { ok: false, reason: "The token can't see the Facebook Page linked to the Instagram account. Assign that Page to the system user." };
      else if (!page.access_token) {
        value = { ok: false, reason: "Meta didn't give a Page access token for the linked Page. Give the system user the Page's messaging task (pages_show_list and pages_manage_metadata)." };
      } else value = { ok: true, pageId: String(page.id), token: page.access_token };
    } catch (e) {
      value = { ok: false, reason: e instanceof InstagramApiError ? e.message : "Couldn't reach Instagram." };
    }
    // Failures are kept only briefly, so fixing the setup shows up on the next Refresh.
    shared.pageToken = { key, at: value.ok ? now : now - PAGE_TOKEN_TTL_MS + 30_000, value };
  }
  if (!value.ok) return value;
  return { ok: true, pageId: value.pageId, client: graphClient({ ...a.config, token: value.token }, "messages") };
}

/** Forgets the Page token (tests). */
export function resetPageTokenCache() {
  shared.pageToken = null;
}

const reasonOf = (e: unknown, fallback: string) => (e instanceof InstagramApiError ? e.message : fallback);
const MESSAGE_FIELDS = "id,created_time,from,to,message";

// ---------------------------------------------------------------- messages

export async function loadConversations(a: Extract<InboxAccount, { ok: true }>, opts: { fresh?: boolean; now?: number } = {}): Promise<Loaded<ConversationSummary[]>> {
  const now = opts.now ?? Date.now();
  const key = `conversations|${a.account.igUserId}`;
  const hit = cached<ConversationSummary[]>(key, Boolean(opts.fresh), now);
  if (hit) return hit;
  const page = await pageMessagingClient(a, now);
  if (!page.ok) return { ok: false, reason: page.reason };
  let value: Loaded<ConversationSummary[]>;
  try {
    const body = await page.client.get<unknown>(`${page.pageId}/conversations`, {
      platform: "instagram",
      fields: `id,updated_time,participants,messages.limit(5){${MESSAGE_FIELDS}}`,
      limit: String(CONVERSATION_LIMIT),
    });
    value = { ok: true, data: parseConversations(body, a.me).slice(0, CONVERSATION_LIMIT), fetchedAt: new Date(now).toISOString() };
  } catch (e) {
    value = { ok: false, reason: reasonOf(e, "Couldn't read the conversations.") };
  }
  // Errors are not cached: the next load or Refresh asks again.
  if (value.ok) remember(key, value, now);
  return value;
}

export async function loadThread(a: Extract<InboxAccount, { ok: true }>, conversationId: string, opts: { fresh?: boolean; now?: number } = {}): Promise<Loaded<Thread>> {
  const now = opts.now ?? Date.now();
  const key = `thread|${conversationId}`;
  const hit = cached<Thread>(key, Boolean(opts.fresh), now);
  if (hit) return hit;
  const page = await pageMessagingClient(a, now);
  if (!page.ok) return { ok: false, reason: page.reason };
  let value: Loaded<Thread>;
  try {
    const body = await page.client.get<{ messages?: { data?: unknown[] } }>(conversationId, {
      fields: `id,updated_time,participants,messages.limit(${THREAD_MESSAGE_LIMIT}){${MESSAGE_FIELDS}}`,
    });
    // Meta documents reading each message by id; when the expansion returns ids only, read the details one by one.
    const raw = (body.messages?.data ?? []).slice(0, THREAD_MESSAGE_LIMIT);
    const detailed = raw.some(needsDetails)
      ? await Promise.all(raw.map((m) => (needsDetails(m) ? page.client.get<unknown>(String((m as { id: string }).id), { fields: MESSAGE_FIELDS }).catch(() => m) : m)))
      : raw;
    const thread = parseThread(body, a.me, detailed);
    value = thread ? { ok: true, data: thread, fetchedAt: new Date(now).toISOString() } : { ok: false, reason: "That conversation couldn't be read." };
  } catch (e) {
    value = { ok: false, reason: reasonOf(e, "Couldn't read the conversation.") };
  }
  if (value.ok) remember(key, value, now);
  return value;
}

export type SendResult = { ok: true; messageId: string | null } | { ok: false; status: number; error: string; maybeSent?: boolean };

/**
 * Checks the thread again (fresh) and the 24-hour window, then sends one text message to the conversation's
 * customer. The recipient comes from Meta's own conversation, never from the browser.
 */
export async function prepareDm(a: Extract<InboxAccount, { ok: true }>, conversationId: string): Promise<{ ok: true; thread: Thread } | { ok: false; status: number; error: string }> {
  const thread = await loadThread(a, conversationId, { fresh: true });
  if (!thread.ok) return { ok: false, status: 502, error: thread.reason };
  if (!thread.data.customerId) return { ok: false, status: 409, error: "Instagram didn't say who is in this conversation, so the hub can't reply. Reply from the Instagram app." };
  const w = replyWindow(thread.data.lastCustomerAt);
  if (!w.open) return { ok: false, status: 409, error: w.reason };
  return { ok: true, thread: thread.data };
}

export async function sendDm(a: Extract<InboxAccount, { ok: true }>, thread: Thread, text: string): Promise<SendResult> {
  const page = await pageMessagingClient(a);
  if (!page.ok) return { ok: false, status: 503, error: page.reason };
  try {
    const body = await page.client.post<{ message_id?: string }>(`${page.pageId}/messages`, {
      recipient: JSON.stringify({ id: thread.customerId }),
      message: JSON.stringify({ text }),
    });
    return { ok: true, messageId: body.message_id ? String(body.message_id) : null };
  } catch (e) {
    // No answer at all (timeout, network): Meta may have sent it.
    if (e instanceof InstagramApiError && e.status === 0) return { ok: false, status: 502, error: `${e.message} It may or may not have been sent: check the conversation before trying again.`, maybeSent: true };
    return { ok: false, status: 502, error: reasonOf(e, "Instagram didn't send the message.") };
  } finally {
    clearInboxCache("conversations");
    cache.delete(`thread|${thread.id}`);
  }
}

// ---------------------------------------------------------------- comments

export async function loadComments(a: Extract<InboxAccount, { ok: true }>, opts: { fresh?: boolean; now?: number } = {}): Promise<Loaded<MediaWithComments[]>> {
  const now = opts.now ?? Date.now();
  const key = `comments|${a.account.igUserId}`;
  const hit = cached<MediaWithComments[]>(key, Boolean(opts.fresh), now);
  if (hit) return hit;
  let value: Loaded<MediaWithComments[]>;
  try {
    const body = await a.client.get<unknown>(`${a.account.igUserId}/media`, {
      fields: "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,comments_count",
      limit: String(MEDIA_LIMIT),
    });
    const media = parseMedia(body).slice(0, MEDIA_LIMIT);
    const withComments = await Promise.all(
      media.map(async (m): Promise<MediaWithComments> => {
        if (m.commentsCount === 0) return { ...m, comments: [], commentsError: null };
        try {
          const c = await a.client.get<unknown>(`${m.id}/comments`, {
            fields: "id,text,username,timestamp,hidden,like_count,from,replies{id,text,username,timestamp,hidden,like_count,from}",
            limit: String(COMMENT_LIMIT),
          });
          return { ...m, comments: parseComments(c, a.me), commentsError: null };
        } catch (e) {
          return { ...m, comments: [], commentsError: reasonOf(e, "Couldn't read this post's comments.") };
        }
      }),
    );
    value = { ok: true, data: withComments, fetchedAt: new Date(now).toISOString() };
  } catch (e) {
    value = { ok: false, reason: reasonOf(e, "Couldn't read the recent posts.") };
  }
  if (value.ok) remember(key, value, now);
  return value;
}

/** Public reply under a comment (POST /{comment-id}/replies). A reply to a reply goes on its top-level comment. */
export async function replyToComment(a: Extract<InboxAccount, { ok: true }>, topLevelId: string, text: string): Promise<SendResult> {
  try {
    const body = await a.client.post<{ id?: string }>(`${topLevelId}/replies`, { message: text });
    return { ok: true, messageId: body.id ? String(body.id) : null };
  } catch (e) {
    if (e instanceof InstagramApiError && e.status === 0) return { ok: false, status: 502, error: `${e.message} It may or may not have been posted: refresh and check before trying again.`, maybeSent: true };
    return { ok: false, status: 502, error: reasonOf(e, "Instagram didn't post the reply.") };
  } finally {
    clearInboxCache("comments");
  }
}

/** Hide or show a comment (POST /{comment-id}?hide=true|false). */
export async function setCommentHidden(a: Extract<InboxAccount, { ok: true }>, commentId: string, hide: boolean): Promise<SendResult> {
  try {
    const body = await a.client.post<{ success?: boolean }>(commentId, { hide: hide ? "true" : "false" });
    if (body.success === false) return { ok: false, status: 502, error: "Instagram didn't change the comment." };
    return { ok: true, messageId: null };
  } catch (e) {
    return { ok: false, status: 502, error: reasonOf(e, "Instagram didn't change the comment.") };
  } finally {
    clearInboxCache("comments");
  }
}
