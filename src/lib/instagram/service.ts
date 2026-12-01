/**
 * The publisher wired to Supabase and the Graph API, for "Publish now" (the signed-in user's client) and the cron
 * (the service role client). Server only.
 */
import type { ServerSupabase } from "@/lib/supabase/server";
import { discoverAccount, graphClient, resetInstagramCache } from "./graph";
import { readInstagramConfig } from "./graph-parse";
import { publishPost, type PublishRequest, type PublishResult, type PublishStore } from "./publish";
import { InstagramMissingError, POST_COLUMNS, approvalHash, ensureFinals, isMissingInstagramTable, loadMedia, signedUrls } from "./store";
import type { PostRow } from "./types";

export function supabasePublishStore(db: ServerSupabase): PublishStore {
  return {
    async claim(postId, from, patch) {
      const { data, error } = await db.from("instagram_posts").update(patch).eq("id", postId).in("status", from).select(POST_COLUMNS);
      if (error) {
        if (isMissingInstagramTable(error)) throw new InstagramMissingError();
        throw new Error("Couldn't start publishing.");
      }
      return ((data ?? []) as PostRow[])[0] ?? null;
    },
    async updatePublishing(postId, patch) {
      const { error } = await db.from("instagram_posts").update(patch).eq("id", postId).eq("status", "publishing");
      if (error) throw new Error("Couldn't save the publishing result.");
    },
    async media(postId) {
      return (await loadMedia(db, [postId])).get(postId) ?? [];
    },
    finals: (post, media) => ensureFinals(db, post, media),
    hash: (post, media) => approvalHash(post, media),
    sign: (paths, ttl) => signedUrls(db, paths, ttl),
    async saveContainer(mediaId, containerId) {
      await db.from("instagram_post_media").update({ ig_container_id: containerId }).eq("id", mediaId);
    },
  };
}

export type ResolvedAccount = { ok: true; igUserId: string; client: ReturnType<typeof graphClient> } | { ok: false; reason: string };

export async function resolveAccount(): Promise<ResolvedAccount> {
  const cfg = readInstagramConfig();
  if (!cfg.ok) return { ok: false, reason: cfg.reason };
  const client = graphClient(cfg.config);
  const found = await discoverAccount(cfg.config, client);
  if (!found.ok) return { ok: false, reason: found.reason };
  return { ok: true, igUserId: found.account.igUserId, client };
}

export async function publishWith(db: ServerSupabase, req: PublishRequest, account: Extract<ResolvedAccount, { ok: true }>): Promise<PublishResult> {
  const result = await publishPost({ store: supabasePublishStore(db), client: account.client, igUserId: account.igUserId }, req);
  // The quota changed; the next page load reads it again.
  resetInstagramCache();
  return result;
}

/** Most scheduled posts one cron call publishes; the rest wait for the next call. */
export const CRON_MAX_POSTS = 5;
/** A post still "publishing" this long after it started is recorded as failed (never retried). */
export const STUCK_MINUTES = 30;
/** A scheduled post more than this late (the cron was off for days) is not posted; the team reschedules it. */
export const MAX_LATE_HOURS = 72;
/** Time one post can take in the worst case; no new post starts with less than this left. */
const PER_POST_MS = 110_000;

export interface CronSummary {
  due: number;
  published: number;
  failed: number;
  notStarted: number;
  stuck: number;
  late: number;
  notConnected: string | null;
}

/**
 * The cron's work: mark stuck posts failed, then publish up to CRON_MAX_POSTS scheduled posts whose time has
 * passed, oldest first, each claimed atomically. Never retries a failed post.
 */
export async function runInstagramCron(db: ServerSupabase, opts: { now?: Date; deadline: number }): Promise<CronSummary> {
  const now = opts.now ?? new Date();
  const summary: CronSummary = { due: 0, published: 0, failed: 0, notStarted: 0, stuck: 0, late: 0, notConnected: null };

  // Stuck in "publishing" (the function was stopped mid-way): failed, with a note to check Instagram.
  const stuckBefore = new Date(now.getTime() - STUCK_MINUTES * 60_000).toISOString();
  const { data: stuck, error: stuckError } = await db
    .from("instagram_posts")
    .select("id,publish_requested_at")
    .eq("status", "publishing")
    .lt("publishing_started_at", stuckBefore);
  if (stuckError) {
    if (isMissingInstagramTable(stuckError)) throw new InstagramMissingError();
    throw new Error("Couldn't read the posts.");
  }
  for (const row of (stuck ?? []) as Pick<PostRow, "id" | "publish_requested_at">[]) {
    const { data } = await db
      .from("instagram_posts")
      .update({
        status: "failed",
        error: row.publish_requested_at
          ? "Publishing didn't finish. It may or may not have posted: check the Instagram profile before trying again."
          : "Publishing didn't finish. Nothing was posted.",
      })
      .eq("id", row.id)
      .eq("status", "publishing")
      .select("id");
    if (data?.length) summary.stuck += 1;
  }

  const { data: dueRows, error } = await db
    .from("instagram_posts")
    .select(POST_COLUMNS)
    .eq("status", "scheduled")
    .lte("scheduled_at", now.toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(50);
  if (error) throw new Error("Couldn't read the scheduled posts.");
  const due = (dueRows ?? []) as PostRow[];
  summary.due = due.length;
  if (!due.length) return summary;

  const store = supabasePublishStore(db);
  const failNow = async (post: PostRow, message: string) => {
    const claimed = await store.claim(post.id, ["scheduled"], { status: "publishing", publishing_started_at: now.toISOString(), published_via: "schedule" });
    if (!claimed) return false;
    await store.updatePublishing(post.id, { status: "failed", error: `${message} Nothing was posted.` });
    return true;
  };

  const lateBefore = now.getTime() - MAX_LATE_HOURS * 3600_000;
  const onTime: PostRow[] = [];
  for (const post of due) {
    if (post.scheduled_at && Date.parse(post.scheduled_at) < lateBefore) {
      if (await failNow(post, `This post missed its time by more than ${MAX_LATE_HOURS} hours, so it wasn't posted late. Reschedule it.`)) summary.late += 1;
    } else onTime.push(post);
  }

  const account = await resolveAccount();
  if (!account.ok) {
    summary.notConnected = account.reason;
    for (const post of onTime) {
      if (await failNow(post, `Instagram wasn't connected at the scheduled time: ${account.reason}`)) summary.failed += 1;
    }
    return summary;
  }

  for (const [i, post] of onTime.entries()) {
    if (i >= CRON_MAX_POSTS || Date.now() + PER_POST_MS > opts.deadline) {
      summary.notStarted += 1;
      continue;
    }
    const result = await publishWith(
      db,
      { postId: post.id, from: ["scheduled"], via: "schedule", by: { id: post.scheduled_by, name: post.scheduled_by_name }, expectedHash: post.approved_hash },
      account,
    );
    if (result.ok) summary.published += 1;
    else if (result.claimed) summary.failed += 1;
  }
  return summary;
}

