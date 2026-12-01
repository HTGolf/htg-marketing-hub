/**
 * Pure parts of the Instagram connection: configuration, discovery parsing and Graph error messages. No network,
 * so it is unit tested. Publishing uses the Instagram API with Facebook Login, on graph.facebook.com.
 *
 * Error subcodes are from Meta's Instagram Platform error code reference. Messages are plain English and never echo
 * Meta's own text (it can include ids).
 */
import type { IgAccount, PublishQuota } from "./types";

export interface InstagramConfig {
  token: string;
  baseUrl: string;
  pageId: string | null;
  igUserId: string | null;
}

export type InstagramConfigResult = { ok: true; config: InstagramConfig } | { ok: false; reason: string };

const digits = (v: string | undefined) => {
  const s = v?.trim() ?? "";
  return /^\d{1,30}$/.test(s) ? s : null;
};

/** META_ACCESS_TOKEN is shared with Meta Ads; META_PAGE_ID and META_IG_USER_ID optionally pin the account. */
export function readInstagramConfig(env: Record<string, string | undefined> = process.env): InstagramConfigResult {
  const token = env.META_ACCESS_TOKEN?.trim() ?? "";
  if (!token) return { ok: false, reason: "META_ACCESS_TOKEN isn't set in Vercel, so the hub can't post to Instagram." };
  if (env.META_PAGE_ID?.trim() && !digits(env.META_PAGE_ID)) return { ok: false, reason: "META_PAGE_ID should be the Page's number." };
  if (env.META_IG_USER_ID?.trim() && !digits(env.META_IG_USER_ID)) {
    return { ok: false, reason: "META_IG_USER_ID should be the Instagram business account's number." };
  }
  const baseUrl = (env.META_API_BASE_URL?.trim() || "https://graph.facebook.com").replace(/\/+$/, "");
  return { ok: true, config: { token, baseUrl, pageId: digits(env.META_PAGE_ID), igUserId: digits(env.META_IG_USER_ID) } };
}

export interface GraphErrorBody {
  code?: number;
  error_subcode?: number;
  type?: string;
}

/**
 * What the call was for, so a permission error names the right permissions: publishing posts, reading and
 * sending messages (Page access token), or reading and moderating comments.
 */
export type GraphArea = "publish" | "messages" | "comments";

/** Where the team turns on API access to the account's messages (Meta's Instagram Messaging get-started guide). */
export const ALLOW_MESSAGES_STEPS =
  "In the Instagram app on the business account: Settings > Messages and story replies > Message controls > Connected tools > Allow access to messages.";

const PERMISSION_MESSAGE: Record<GraphArea, string> = {
  publish:
    "The Meta token isn't allowed to publish to Instagram. It needs instagram_basic, instagram_content_publish and pages_read_engagement, with the Page and Instagram account assigned to it.",
  messages: `The Meta token isn't allowed to read or send Instagram messages. It needs instagram_manage_messages, instagram_basic and pages_manage_metadata, with the Page assigned to the system user for messaging, and the account must allow API access to its messages. ${ALLOW_MESSAGES_STEPS}`,
  comments:
    "The Meta token isn't allowed to read or moderate Instagram comments. It needs instagram_manage_comments, instagram_basic and pages_read_engagement, with the Page and Instagram account assigned to it.",
};

/**
 * Messaging and comment subcodes, from Meta's Messenger Platform common error codes (they cover the Instagram
 * Messaging API). Checked before the publishing ones.
 */
function inboxSubcodeMessage(sub: number | undefined): string | null {
  switch (sub) {
    case 2534022:
    case 2018278:
    case 2018065:
      return "This conversation is outside Instagram's 24-hour reply window: the customer hasn't written in the last 24 hours. Reply from the Instagram app, or wait until they write again.";
    case 2534041:
      return `The Instagram account has turned off API access to its messages. ${ALLOW_MESSAGES_STEPS}`;
    case 2534077:
    case 2534013:
      return "Meta can't confirm the link between the Facebook Page and the Instagram account. Re-link them in Meta Business Suite.";
    case 2534014:
    case 2018001:
      return "Instagram couldn't find that person. They may have deleted their account or blocked the business.";
    case 2018108:
    case 1545041:
      return "This person can't receive messages from the business right now.";
    case 1893063:
      return "Instagram has temporarily restricted the account from sending messages. Check the account in the Instagram app.";
    case 2534029:
      return "Meta has blocked the business from sending messages through the API because of a policy issue. Check Meta Business Suite.";
    case 2534037:
    case 2018300:
      return "Another app controls this conversation right now, so the hub can't reply. Reply from the Instagram app.";
    case 2534040:
      return "Meta is rate limiting requests. Try again in a few minutes.";
    case 9000001:
      return "That message was deleted.";
  }
  return null;
}

/** A Graph API error as a sentence for the team. `area` says what was being done (it decides the permission text). */
export function instagramErrorMessage(status: number | undefined, error?: GraphErrorBody | null, area: GraphArea = "publish"): string {
  const code = error?.code;
  const sub = error?.error_subcode;
  const inbox = inboxSubcodeMessage(sub);
  if (inbox) return inbox;
  if (code === 551) return "This person isn't receiving messages from the business right now.";
  if (code === 3 && area === "messages") {
    return `The Meta app can't use Instagram messaging yet. Add Instagram messaging to the app in the Meta developer dashboard, and make sure the account allows it. ${ALLOW_MESSAGES_STEPS}`;
  }
  switch (sub) {
    case 2207042:
      return "Instagram's daily publishing limit has been reached. Try again tomorrow.";
    case 2207009:
      return "Instagram refused the image's shape. It must be between 4:5 and 1.91:1.";
    case 2207004:
      return "The image is over Instagram's 8 MB limit.";
    case 2207005:
      return "Instagram couldn't read the image format. Only JPEG is accepted.";
    case 2207010:
      return "The caption is too long for Instagram (2,200 characters, 30 hashtags and 20 @ tags at most).";
    case 2207040:
      return "The caption has more than 20 @ tags.";
    case 2207028:
      return "A carousel needs 2 to 10 photos.";
    case 2207052:
      return "Instagram couldn't download the image from the hub's storage link. Try again.";
    case 2207003:
      return "Instagram took too long to download the image. Try again.";
    case 2207027:
      return "Instagram hadn't finished processing the image yet. Try again in a minute.";
    case 2207020:
    case 2207006:
    case 2207008:
      return "Instagram's upload expired before it was posted. Try again.";
    case 2207050:
      return "The Instagram account is restricted. Open the Instagram app to see what it needs.";
    case 2207051:
      return "Instagram flagged this as possible spam and blocked it for now. Wait a while before trying again.";
    case 2207001:
    case 2207032:
    case 2207053:
      return "Instagram had a problem creating the post. Try again.";
  }
  if (code === 190) return "Meta rejected the access token. It may have expired: create a new one and update META_ACCESS_TOKEN.";
  if (code === 10 || code === 200 || (code !== undefined && code > 200 && code < 300)) return PERMISSION_MESSAGE[area];
  if (code === 9 && area === "publish") return "Instagram's daily publishing limit has been reached. Try again tomorrow.";
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80002 || status === 429) {
    return "Meta is rate limiting requests. Try again in a few minutes.";
  }
  if (code === 25) return "The Instagram account is restricted. Open the Instagram app to see what it needs.";
  if (code === 100 && area !== "publish") return "Instagram couldn't find that conversation, post or comment, or the token can't see it. Refresh and try again.";
  if (code === 100) return "Meta didn't recognise the request. Check META_IG_USER_ID and META_PAGE_ID if they are set.";
  if (status && status >= 500) return "Instagram didn't respond properly. Try again in a minute.";
  return `Instagram returned an error${status ? ` (${status})` : ""}.`;
}

/** A container's ERROR status carries a subcode in its `status` text ("Error: ... 2207xxx"); find it. */
export function containerErrorMessage(statusText: string | null | undefined): string {
  const m = /\b(22070\d\d)\b/.exec(statusText ?? "");
  if (m) return instagramErrorMessage(400, { error_subcode: Number(m[1]) });
  return "Instagram couldn't process the image. Try again, or try a different photo.";
}

interface AccountsPage {
  data?: {
    id?: string;
    name?: string;
    instagram_business_account?: { id?: string; username?: string; profile_picture_url?: string };
  }[];
}

/** Only https picture links are shown. */
export function safePicture(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Picks the Instagram account from /me/accounts: the Page named by META_PAGE_ID, or the only Page with an
 * Instagram business account. Several and no override is an error that names them.
 */
export function pickAccount(page: AccountsPage, pageId: string | null): { ok: true; account: IgAccount } | { ok: false; reason: string } {
  const pages = (page.data ?? []).filter((p) => p.id);
  const withIg = pages.filter((p) => p.instagram_business_account?.id);
  const chosen = pageId ? withIg.find((p) => p.id === pageId) : withIg.length === 1 ? withIg[0] : null;
  if (!chosen) {
    if (pageId && pages.some((p) => p.id === pageId)) return { ok: false, reason: "The Page in META_PAGE_ID has no Instagram business account linked to it." };
    if (pageId) return { ok: false, reason: "The token can't see the Page in META_PAGE_ID. Assign that Page to the system user." };
    if (withIg.length === 0) {
      return {
        ok: false,
        reason: pages.length
          ? "None of the Pages this token can see has an Instagram business account linked. Link the account to the Page in Meta Business Suite."
          : "The token can't see any Facebook Page. Assign the Harry Taylor Golf Page to the system user (pages_show_list).",
      };
    }
    const names = withIg.map((p) => `@${p.instagram_business_account?.username ?? p.instagram_business_account?.id}`).join(", ");
    return { ok: false, reason: `The token can see several Instagram accounts (${names}). Set META_IG_USER_ID or META_PAGE_ID to choose one.` };
  }
  const ig = chosen.instagram_business_account!;
  return {
    ok: true,
    account: {
      igUserId: String(ig.id),
      username: ig.username?.trim() || "instagram",
      pictureUrl: safePicture(ig.profile_picture_url),
      pageId: String(chosen.id),
      pageName: chosen.name ?? null,
    },
  };
}

/** GET /<IG_ID>/content_publishing_limit -> { used, total, windowHours }, or null when the shape is unexpected. */
export function parseQuota(body: unknown): PublishQuota | null {
  const row = (body as { data?: { quota_usage?: unknown; config?: { quota_total?: unknown; quota_duration?: unknown } }[] } | null)?.data?.[0];
  if (!row) return null;
  const used = Number(row.quota_usage ?? 0);
  const total = Number(row.config?.quota_total ?? 50);
  const duration = Number(row.config?.quota_duration ?? 86400);
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) return null;
  return { used, total, windowHours: Number.isFinite(duration) && duration > 0 ? Math.round(duration / 3600) : 24 };
}

export const CONTAINER_STATUSES = ["EXPIRED", "ERROR", "FINISHED", "IN_PROGRESS", "PUBLISHED"] as const;
export type ContainerStatus = (typeof CONTAINER_STATUSES)[number];

export function parseContainerStatus(body: unknown): { code: ContainerStatus | null; status: string | null } {
  const b = body as { status_code?: unknown; status?: unknown } | null;
  const code = typeof b?.status_code === "string" && (CONTAINER_STATUSES as readonly string[]).includes(b.status_code) ? (b.status_code as ContainerStatus) : null;
  return { code, status: typeof b?.status === "string" ? b.status : null };
}
