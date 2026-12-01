/**
 * Publishing one post to Instagram, safely. The same code runs for "Publish now" and for the cron.
 *
 * 1. Claim the row: a conditional update moves it from an allowed status to "publishing". Only one caller can win,
 *    so a post is never published twice by two clicks, two tabs or a click racing the cron.
 * 2. Check it again (photos, caption limits), render the final JPEGs, and compare with what was approved.
 * 3. Check the account's publishing limit (content_publishing_limit).
 * 4. Create the container(s) from short-lived signed links, wait until Instagram has processed them (FINISHED).
 * 5. Record publish_requested_at, then call media_publish. From that moment the post may be live, so a failure is
 *    recorded as "may have posted" and nothing retries it automatically.
 *
 * Network and database work go through small interfaces, so the flow is unit tested with fakes.
 */
import {
  InstagramApiError,
  containerStatus,
  createCarouselContainer,
  createImageContainer,
  mediaPermalink,
  publishContainer,
  publishingQuota,
  type GraphClient,
} from "./graph";
import { containerErrorMessage } from "./graph-parse";
import { PUBLISH_URL_TTL, postProblems } from "./rules";
import type { MediaRow, PostRow, PostStatus } from "./types";

export interface PublishStore {
  /** Conditional update: status in `from` -> "publishing". Returns the row only when this call won. */
  claim(postId: string, from: PostStatus[], patch: Partial<PostRow>): Promise<PostRow | null>;
  /** Update a post only while it is still "publishing". */
  updatePublishing(postId: string, patch: Partial<PostRow>): Promise<void>;
  media(postId: string): Promise<MediaRow[]>;
  finals(post: PostRow, media: MediaRow[]): Promise<MediaRow[]>;
  hash(post: PostRow, media: MediaRow[]): string;
  sign(paths: string[], ttlSeconds: number): Promise<Map<string, string>>;
  saveContainer(mediaId: string, containerId: string): Promise<void>;
}

export interface PublishDeps {
  store: PublishStore;
  client: GraphClient;
  igUserId: string;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** Waits between container status checks (ms). Images are usually ready within seconds. */
  pollDelays?: number[];
}

export interface PublishRequest {
  postId: string;
  /** Statuses the post may be published from: ["scheduled"] for the cron; the composer also allows drafts. */
  from: PostStatus[];
  via: "manual" | "schedule";
  by: { id: string | null; name: string | null };
  /** The approval hash the caller saw (confirm dialog) or stored (schedule). Publishing stops if it differs. */
  expectedHash: string | null;
}

export type PublishResult =
  | { ok: true; mediaId: string | null; permalink: string | null }
  | { ok: false; claimed: boolean; error: string; posted: "no" | "maybe" };

export const DEFAULT_POLL_DELAYS = [1500, 2000, 3000, 4000, 5000, 5000, 10000, 10000, 15000, 15000];

const NOTHING_POSTED = "Nothing was posted.";
const MAYBE_POSTED = "It may or may not have posted: check the Instagram profile before trying again.";

export async function publishPost(deps: PublishDeps, req: PublishRequest): Promise<PublishResult> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const delays = deps.pollDelays ?? DEFAULT_POLL_DELAYS;
  const { store, client, igUserId } = deps;

  const post = await store.claim(req.postId, req.from, {
    status: "publishing",
    publishing_started_at: now().toISOString(),
    publish_requested_at: null,
    error: null,
    published_via: req.via,
    published_by: req.by.id,
    published_by_name: req.by.name,
  });
  if (!post) {
    return { ok: false, claimed: false, posted: "no", error: "This post is already being published, or it is no longer in a state that can be published. Reload to see where it is." };
  }

  const fail = async (message: string, posted: "no" | "maybe"): Promise<PublishResult> => {
    const error = `${message} ${posted === "no" ? NOTHING_POSTED : MAYBE_POSTED}`.slice(0, 1000);
    await store.updatePublishing(post.id, { status: "failed", error }).catch(() => null);
    return { ok: false, claimed: true, error, posted };
  };

  let requested = false;
  let parentId: string | null = null;
  try {
    // 2. The post as it is now, rendered exactly, and the same as what was approved.
    const rows = await store.media(post.id);
    const problems = postProblems({ format: post.format, caption: post.caption, media: rows });
    if (problems.length) return await fail(problems.join(" "), "no");
    const media = await store.finals(post, rows);
    if (req.expectedHash && store.hash(post, media) !== req.expectedHash) {
      return await fail("The post changed after it was approved. Review it and approve it again.", "no");
    }

    // 3. The account's rolling 24-hour publishing limit.
    const quota = await publishingQuota(client, igUserId, true);
    if (quota.used >= quota.total) {
      return await fail(`Instagram's publishing limit is used up (${quota.used} of ${quota.total} posts in ${quota.windowHours} hours).`, "no");
    }

    // 4. Containers from short-lived signed links to the final JPEGs.
    const urls = await store.sign(media.map((m) => m.final_path ?? ""), PUBLISH_URL_TTL);
    const urlFor = (m: MediaRow) => {
      const u = m.final_path ? urls.get(m.final_path) : undefined;
      if (!u) throw new Error("A storage link for a photo couldn't be created.");
      return u;
    };
    if (post.format === "carousel") {
      const children: string[] = [];
      for (const m of media) {
        const id = await createImageContainer(client, igUserId, urlFor(m), { carouselItem: true });
        await store.saveContainer(m.id, id);
        children.push(id);
      }
      parentId = await createCarouselContainer(client, igUserId, children, post.caption);
    } else {
      parentId = await createImageContainer(client, igUserId, urlFor(media[0]), { caption: post.caption });
      await store.saveContainer(media[0].id, parentId);
    }
    await store.updatePublishing(post.id, { container_id: parentId });

    let ready = false;
    for (let i = 0; i <= delays.length; i++) {
      const s = await containerStatus(client, parentId);
      if (s.code === "FINISHED") {
        ready = true;
        break;
      }
      if (s.code === "ERROR") return await fail(containerErrorMessage(s.status), "no");
      if (s.code === "EXPIRED") return await fail("Instagram's upload expired before it was posted.", "no");
      if (s.code === "PUBLISHED") break;
      if (i < delays.length) await sleep(delays[i]);
    }
    if (!ready) return await fail("Instagram was still processing the photos after a minute and a half.", "no");

    // 5. Past this line the post may be live: never retried automatically.
    await store.updatePublishing(post.id, { publish_requested_at: now().toISOString() });
    requested = true;
    const mediaId = await publishContainer(client, igUserId, parentId);
    const permalink = await mediaPermalink(client, mediaId);
    await store.updatePublishing(post.id, {
      status: "published",
      ig_media_id: mediaId,
      permalink,
      published_at: now().toISOString(),
      error: null,
    });
    return { ok: true, mediaId, permalink };
  } catch (e) {
    const message = e instanceof InstagramApiError || e instanceof Error ? e.message : "Something went wrong.";
    if (!requested) return await fail(message, "no");
    // media_publish failed or did not answer. Ask the container what happened before deciding.
    if (parentId) {
      const s = await containerStatus(client, parentId).catch(() => null);
      if (s?.code === "PUBLISHED") {
        await store.updatePublishing(post.id, { status: "published", published_at: now().toISOString(), error: null }).catch(() => null);
        return { ok: true, mediaId: null, permalink: null };
      }
      if (s?.code === "FINISHED") return await fail(message, "no");
    }
    return await fail(message, "maybe");
  }
}
