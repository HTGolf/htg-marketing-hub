/**
 * Pure parts of the Instagram inbox: reading Graph responses for conversations, messages, media and comments,
 * the 24-hour reply window, and the limits on what the team may send. No network, so it is unit tested.
 *
 * Messages and comments are read live from Meta (through a short in-memory cache) and never saved in the
 * database; only what the team sends is recorded (instagram_outbox, migration 0009).
 */
import { z } from "zod";
import { safePicture } from "./graph-parse";

/** Instagram's standard messaging window: a business may reply within 24 hours of the customer's last message. */
export const REPLY_WINDOW_HOURS = 24;
/** Send API: text must be UTF-8 and at most 1,000 bytes (Meta's Instagram Messaging "Send a Message"). */
export const DM_MAX_BYTES = 1000;
/** Comments share the caption limit. */
export const COMMENT_MAX_CHARS = 2200;
/** How much one page load reads: modest, so a page load is a handful of Graph calls. */
export const CONVERSATION_LIMIT = 20;
export const THREAD_MESSAGE_LIMIT = 20;
export const MEDIA_LIMIT = 10;
export const COMMENT_LIMIT = 50;

export interface Me {
  igUserId: string;
  username: string;
}

export interface DmMessage {
  id: string;
  at: string | null;
  fromMe: boolean;
  /** Empty when the message is only an attachment, sticker, reaction or story reply the API gives no text for. */
  text: string;
}

export type ReplyWindow = { open: true; closesAt: string } | { open: false; lastCustomerAt: string | null; reason: string };

export interface ConversationSummary {
  id: string;
  username: string;
  /** The customer's Instagram-scoped id (the recipient of a reply). */
  customerId: string | null;
  updatedAt: string | null;
  last: DmMessage | null;
  /** The newest customer message among those read, or null when none of them is from the customer. */
  lastCustomerAt: string | null;
}

export interface Thread {
  id: string;
  username: string;
  customerId: string | null;
  updatedAt: string | null;
  /** Oldest first. At most the 20 most recent (Meta only returns details for those). */
  messages: DmMessage[];
  lastCustomerAt: string | null;
}

export interface IgComment {
  id: string;
  text: string;
  username: string;
  at: string | null;
  hidden: boolean;
  likeCount: number;
  fromMe: boolean;
  replies: IgComment[];
}

export interface MediaWithComments {
  id: string;
  caption: string;
  mediaType: string;
  imageUrl: string | null;
  permalink: string | null;
  at: string | null;
  commentsCount: number;
  comments: IgComment[];
  /** Set when this post's comments couldn't be read (the others still show). */
  commentsError: string | null;
}

// ---------------------------------------------------------------- Graph shapes (loose; everything is checked)

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const iso = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  const s = str(v);
  if (!s) return null;
  const t = Date.parse(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const list = (v: unknown): unknown[] => {
  const data = (v as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? data : [];
};
type Party = { id: string | null; username: string | null };
const party = (v: unknown): Party => {
  const p = v as { id?: unknown; username?: unknown } | null;
  return { id: p?.id == null ? null : String(p.id), username: str(p?.username) };
};

export function isMe(p: Party, me: Me): boolean {
  if (p.id && p.id === me.igUserId) return true;
  return Boolean(p.username && p.username.toLowerCase() === me.username.toLowerCase());
}

export function parseMessage(raw: unknown, me: Me): DmMessage | null {
  const m = raw as { id?: unknown; created_time?: unknown; from?: unknown; message?: unknown } | null;
  if (!m || m.id == null) return null;
  return { id: String(m.id), at: iso(m.created_time), fromMe: isMe(party(m.from), me), text: typeof m.message === "string" ? m.message : "" };
}

/** True when a message came back without its details (only id), so it has to be read on its own. */
export function needsDetails(raw: unknown): boolean {
  const m = raw as { id?: unknown; from?: unknown; created_time?: unknown } | null;
  return Boolean(m && m.id != null && (!m.from || !m.created_time));
}

/** The other person in a conversation: from participants, otherwise from the messages' senders and recipients. */
function customerOf(raw: { participants?: unknown; messages?: unknown }, me: Me): Party {
  const people = list(raw.participants).map(party);
  const other = people.find((p) => (p.id || p.username) && !isMe(p, me));
  if (other) return other;
  for (const m of list(raw.messages)) {
    const msg = m as { from?: unknown; to?: unknown };
    const candidates = [party(msg.from), ...list(msg.to).map(party)];
    const found = candidates.find((p) => (p.id || p.username) && !isMe(p, me));
    if (found) return found;
  }
  return { id: null, username: null };
}

const newest = (messages: DmMessage[]) => [...messages].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
const lastFromCustomer = (messages: DmMessage[]) => newest(messages).find((m) => !m.fromMe && m.at)?.at ?? null;

/** GET /{page-id}/conversations?platform=instagram&fields=participants,updated_time,messages.limit(n){…} */
export function parseConversations(body: unknown, me: Me): ConversationSummary[] {
  const out: ConversationSummary[] = [];
  for (const raw of list(body)) {
    const c = raw as { id?: unknown; updated_time?: unknown; participants?: unknown; messages?: unknown };
    if (c?.id == null) continue;
    const messages = list(c.messages).map((m) => parseMessage(m, me)).filter((m): m is DmMessage => Boolean(m));
    const customer = customerOf(c, me);
    out.push({
      id: String(c.id),
      username: customer.username ?? "instagram user",
      customerId: customer.id,
      updatedAt: iso(c.updated_time),
      last: newest(messages)[0] ?? null,
      lastCustomerAt: lastFromCustomer(messages),
    });
  }
  return out.sort((a, b) => (b.updatedAt ?? b.last?.at ?? "").localeCompare(a.updatedAt ?? a.last?.at ?? ""));
}

/** GET /{conversation-id}?fields=participants,updated_time,messages.limit(20){…}, messages already detailed. */
export function parseThread(body: unknown, me: Me, detailed?: unknown[]): Thread | null {
  const c = body as { id?: unknown; updated_time?: unknown; participants?: unknown; messages?: unknown } | null;
  if (c?.id == null) return null;
  const rawMessages = detailed ?? list(c.messages);
  const messages = rawMessages
    .map((m) => parseMessage(m, me))
    .filter((m): m is DmMessage => Boolean(m))
    .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  const customer = customerOf({ participants: c.participants, messages: { data: rawMessages } }, me);
  return {
    id: String(c.id),
    username: customer.username ?? "instagram user",
    customerId: customer.id,
    updatedAt: iso(c.updated_time),
    messages,
    lastCustomerAt: lastFromCustomer(messages),
  };
}

/**
 * Whether the team may reply now: within 24 hours of the customer's last message. Meta's Human Agent tag (7 days)
 * needs App Review and business verification, so the hub doesn't use it.
 */
export function replyWindow(lastCustomerAt: string | null, now: number = Date.now()): ReplyWindow {
  if (!lastCustomerAt) {
    return {
      open: false,
      lastCustomerAt: null,
      reason: "None of the recent messages here are from the customer, so Instagram's 24-hour reply window can't be confirmed. Reply from the Instagram app, or wait until they write again.",
    };
  }
  const closes = Date.parse(lastCustomerAt) + REPLY_WINDOW_HOURS * 3600_000;
  if (Number.isFinite(closes) && now < closes) return { open: true, closesAt: new Date(closes).toISOString() };
  return {
    open: false,
    lastCustomerAt,
    reason: "Their last message was more than 24 hours ago, so Instagram doesn't allow the business to reply through the API. Reply from the Instagram app, or wait until they write again.",
  };
}

/** "5 hours left" for an open window. */
export function windowLeft(closesAt: string, now: number = Date.now()): string {
  const mins = Math.max(0, Math.round((Date.parse(closesAt) - now) / 60_000));
  if (mins < 60) return mins <= 1 ? "less than a minute left" : `${mins} minutes left`;
  const hours = Math.floor(mins / 60);
  return hours === 1 ? "1 hour left" : `${hours} hours left`;
}

// ---------------------------------------------------------------- media and comments

export function parseComment(raw: unknown, me: Me): IgComment | null {
  const c = raw as { id?: unknown; text?: unknown; username?: unknown; from?: unknown; timestamp?: unknown; hidden?: unknown; like_count?: unknown; replies?: unknown } | null;
  if (c?.id == null) return null;
  const from = party(c.from);
  const username = str(c.username) ?? from.username ?? "instagram user";
  return {
    id: String(c.id),
    text: typeof c.text === "string" ? c.text : "",
    username,
    at: iso(c.timestamp),
    hidden: c.hidden === true,
    likeCount: Number.isFinite(Number(c.like_count)) ? Number(c.like_count) : 0,
    fromMe: isMe({ id: from.id, username }, me),
    replies: list(c.replies)
      .map((r) => parseComment(r, me))
      .filter((r): r is IgComment => Boolean(r))
      .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? "")),
  };
}

/** GET /{media-id}/comments (newest first, top-level, with replies through field expansion). */
export function parseComments(body: unknown, me: Me): IgComment[] {
  return list(body)
    .map((c) => parseComment(c, me))
    .filter((c): c is IgComment => Boolean(c))
    .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
}

/** GET /{ig-user-id}/media */
export function parseMedia(body: unknown): Omit<MediaWithComments, "comments" | "commentsError">[] {
  const out: Omit<MediaWithComments, "comments" | "commentsError">[] = [];
  for (const raw of list(body)) {
    const m = raw as { id?: unknown; caption?: unknown; media_type?: unknown; media_url?: unknown; thumbnail_url?: unknown; permalink?: unknown; timestamp?: unknown; comments_count?: unknown };
    if (m?.id == null) continue;
    const type = str(m.media_type) ?? "IMAGE";
    out.push({
      id: String(m.id),
      caption: typeof m.caption === "string" ? m.caption : "",
      mediaType: type,
      imageUrl: safePicture(type === "VIDEO" ? (m.thumbnail_url ?? m.media_url) : m.media_url),
      permalink: safePicture(m.permalink),
      at: iso(m.timestamp),
      commentsCount: Number.isFinite(Number(m.comments_count)) ? Number(m.comments_count) : 0,
    });
  }
  return out;
}

/** A comment and the post it is on, from the loaded list; replies count too (their top-level comment is `parent`). */
export function findComment(media: MediaWithComments[], commentId: string): { media: MediaWithComments; comment: IgComment; parent: IgComment | null } | null {
  for (const m of media) {
    for (const c of m.comments) {
      if (c.id === commentId) return { media: m, comment: c, parent: null };
      const r = c.replies.find((x) => x.id === commentId);
      if (r) return { media: m, comment: r, parent: c };
    }
  }
  return null;
}

// ---------------------------------------------------------------- what the team sends

export const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

/** Ids as Meta returns them: numeric for comments and media, base64-like for conversations. */
export const conversationIdSchema = z.string().regex(/^[A-Za-z0-9_\-=:.]{1,200}$/);
export const graphIdSchema = z.string().regex(/^\d{1,40}$/);

export type TextCheck = { ok: true; text: string } | { ok: false; error: string };

export function checkDmText(raw: string): TextCheck {
  const text = raw.replace(/\r\n/g, "\n").trim();
  if (!text) return { ok: false, error: "Write a reply first." };
  const bytes = utf8Bytes(text);
  if (bytes > DM_MAX_BYTES) return { ok: false, error: `Instagram allows ${DM_MAX_BYTES.toLocaleString("en-US")} bytes in a message; this is ${bytes.toLocaleString("en-US")}. Shorten it.` };
  return { ok: true, text };
}

export function checkCommentText(raw: string): TextCheck {
  const text = raw.replace(/\r\n/g, "\n").trim();
  if (!text) return { ok: false, error: "Write a reply first." };
  const chars = [...text].length;
  if (chars > COMMENT_MAX_CHARS) return { ok: false, error: `Instagram allows ${COMMENT_MAX_CHARS.toLocaleString("en-US")} characters in a comment; this is ${chars.toLocaleString("en-US")}.` };
  return { ok: true, text };
}

/** Cuts text to at most `maxBytes` UTF-8 bytes without splitting a character. */
export function clipBytes(text: string, maxBytes: number): string {
  if (utf8Bytes(text) <= maxBytes) return text;
  let out = "";
  for (const ch of text) {
    if (utf8Bytes(out + ch) > maxBytes) break;
    out += ch;
  }
  return out.trimEnd();
}
