/**
 * Reads and writes for instagram_posts, instagram_post_media and the private instagram-media bucket. Used with the
 * signed-in user's client (pages and API routes) and with the service role client (the cron).
 */
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { EXTENSION, type AllowedImageType } from "@/lib/photos";
import type { ServerSupabase } from "@/lib/supabase/server";
import { finalKey, renderFinal } from "./render";
import { VIEW_URL_TTL, normalizeCrop } from "./rules";
import { INSTAGRAM_BUCKET, type MediaRow, type MediaView, type PostRow, type PostView } from "./types";

export { INSTAGRAM_BUCKET };
export const INSTAGRAM_SETUP_MESSAGE = "Instagram posts aren't set up yet. Run migration 0008 in Supabase.";

export const POST_COLUMNS =
  "id,format,caption,crop_ratio,item_id,status,scheduled_at,scheduled_by,scheduled_by_name,approved_hash,publishing_started_at,publish_requested_at,container_id,ig_media_id,permalink,published_at,published_via,published_by,published_by_name,error,created_by,created_by_name,created_at,updated_at";
export const MEDIA_COLUMNS =
  "id,post_id,position,kind,source,source_photo_id,source_path,width,height,crop,final_path,final_key,ig_container_id,created_at";

export class InstagramMissingError extends Error {
  constructor() {
    super(INSTAGRAM_SETUP_MESSAGE);
    this.name = "InstagramMissingError";
  }
}

/** PostgREST says this when migration 0008 has not been run. */
export function isMissingInstagramTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01" || /instagram_post/.test(error.message ?? "");
}

function fail(error: { code?: string; message?: string }, what: string): never {
  if (isMissingInstagramTable(error)) throw new InstagramMissingError();
  throw new Error(`Couldn't ${what}.`);
}

// ---------------------------------------------------------------- storage paths

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SOURCE_RE = new RegExp(`^(${UUID})/src/${UUID}\\.(jpg|png|webp)$`);

/** A fresh path for an original. Browser file names are never used. */
export function newSourcePath(postId: string, type: AllowedImageType, id: string = randomUUID()): string {
  return `${postId}/src/${id}.${EXTENSION[type]}`;
}

export function newFinalPath(postId: string, id: string = randomUUID()): string {
  return `${postId}/final/${id}.jpg`;
}

/** True when `path` is an original path this app would generate for this post. */
export function isOwnSourcePath(postId: string, path: string): boolean {
  const m = SOURCE_RE.exec(path);
  return Boolean(m && m[1] === postId.toLowerCase());
}

// ---------------------------------------------------------------- reads

export async function listPosts(db: ServerSupabase, limit = 300): Promise<PostRow[]> {
  const { data, error } = await db.from("instagram_posts").select(POST_COLUMNS).order("created_at", { ascending: false }).limit(limit);
  if (error) fail(error, "load the Instagram posts");
  return (data ?? []) as PostRow[];
}

export async function getPost(db: ServerSupabase, id: string): Promise<PostRow | null> {
  if (!z.guid().safeParse(id).success) return null;
  const { data, error } = await db.from("instagram_posts").select(POST_COLUMNS).eq("id", id).maybeSingle();
  if (error) fail(error, "load the post");
  return (data as PostRow | null) ?? null;
}

export async function loadMedia(db: ServerSupabase, postIds: string[]): Promise<Map<string, MediaRow[]>> {
  const out = new Map<string, MediaRow[]>();
  if (!postIds.length) return out;
  const { data, error } = await db.from("instagram_post_media").select(MEDIA_COLUMNS).in("post_id", postIds).order("position", { ascending: true });
  if (error) fail(error, "load the post's photos");
  for (const row of (data ?? []) as MediaRow[]) out.set(row.post_id, [...(out.get(row.post_id) ?? []), row]);
  for (const list of out.values()) list.sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
  return out;
}

/**
 * Posts on the calendar page: scheduled, publishing and published ones, plus drafts and failed posts that have a
 * planned day (migration 0014). Missing table: none.
 */
export async function calendarPosts(db: ServerSupabase): Promise<{ id: string; caption: string; status: PostRow["status"]; at: string }[]> {
  const planned: { id: string; caption: string; status: PostRow["status"]; at: string }[] = [];
  try {
    const { data, error } = await db
      .from("instagram_posts")
      .select("id,caption,status,planned_at")
      .in("status", ["draft", "failed"])
      .not("planned_at", "is", null)
      .limit(1000);
    if (!error) {
      for (const r of (data ?? []) as { id: string; caption: string; status: PostRow["status"]; planned_at: string | null }[]) {
        if (r.planned_at) planned.push({ id: r.id, caption: r.caption, status: r.status, at: r.planned_at });
      }
    }
  } catch {
    // Before migration 0014.
  }
  try {
    const { data, error } = await db
      .from("instagram_posts")
      .select("id,caption,status,scheduled_at,published_at")
      .in("status", ["scheduled", "publishing", "published"])
      .limit(1000);
    if (error) return [];
    return ((data ?? []) as Pick<PostRow, "id" | "caption" | "status" | "scheduled_at" | "published_at">[])
      .map((r) => ({ id: r.id, caption: r.caption, status: r.status, at: (r.status === "published" ? r.published_at : r.scheduled_at) ?? r.scheduled_at ?? "" }))
      .filter((r) => r.at)
      .concat(planned);
  } catch {
    return planned;
  }
}

export async function signedUrls(db: ServerSupabase, paths: string[], ttl = VIEW_URL_TTL): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return urls;
  const { data } = await db.storage.from(INSTAGRAM_BUCKET).createSignedUrls(unique, ttl);
  for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  return urls;
}

export function toMediaView(row: MediaRow, ratio: PostRow["crop_ratio"], url: string | null, designed = false): MediaView {
  return {
    id: row.id,
    position: row.position,
    width: row.width,
    height: row.height,
    crop: normalizeCrop(row.width, row.height, ratio, row.crop),
    url,
    source: row.source,
    designed,
  };
}

/**
 * Which photos were made in the slide designer. A separate, forgiving read: before migration 0012 there is no
 * design column, and the posts must keep working, so any error means "none".
 */
export async function designedMediaIds(db: ServerSupabase, mediaIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!mediaIds.length) return out;
  try {
    const { data, error } = await db.from("instagram_post_media").select("id").in("id", mediaIds).not("design", "is", null);
    if (error) return out;
    for (const r of (data ?? []) as { id: string }[]) out.add(r.id);
  } catch {
    // No design column yet.
  }
  return out;
}

/**
 * Planned times (migration 0014). A separate, forgiving read like designedMediaIds: before the migration there is no
 * planned_at column, and everything else must keep working, so any error means "none planned".
 */
export async function plannedTimes(db: ServerSupabase, postIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!postIds.length) return out;
  try {
    const { data, error } = await db.from("instagram_posts").select("id,planned_at").in("id", postIds).not("planned_at", "is", null);
    if (error) return out;
    for (const r of (data ?? []) as { id: string; planned_at: string | null }[]) if (r.planned_at) out.set(r.id, r.planned_at);
  } catch {
    // No planned_at column yet.
  }
  return out;
}

/** Saves a planned time; false when migration 0014 hasn't run (the caller says so). */
export async function savePlannedAt(db: ServerSupabase, postId: string, at: string | null): Promise<boolean> {
  try {
    const { error } = await db.from("instagram_posts").update({ planned_at: at }).eq("id", postId);
    return !error;
  } catch {
    return false;
  }
}

/** Rows for the browser, with signed links to the originals (the preview crops them exactly like the server). */
export async function toPostViews(db: ServerSupabase, posts: PostRow[], media: Map<string, MediaRow[]>, titles: Record<string, string>): Promise<PostView[]> {
  const all = [...media.values()].flat();
  const [urls, designed, planned] = await Promise.all([
    signedUrls(db, all.map((m) => m.source_path)),
    designedMediaIds(db, all.map((m) => m.id)),
    plannedTimes(db, posts.map((p) => p.id)),
  ]);
  return posts.map((p) => ({
    id: p.id,
    format: p.format,
    caption: p.caption,
    cropRatio: p.crop_ratio,
    itemId: p.item_id,
    itemTitle: p.item_id ? (titles[p.item_id] ?? null) : null,
    status: p.status,
    scheduledAt: p.scheduled_at,
    plannedAt: planned.get(p.id) ?? null,
    scheduledByName: p.scheduled_by_name,
    publishRequestedAt: p.publish_requested_at,
    publishingStartedAt: p.publishing_started_at,
    permalink: p.permalink,
    publishedAt: p.published_at,
    publishedVia: p.published_via,
    publishedByName: p.published_by_name,
    error: p.error,
    createdByName: p.created_by_name,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    media: (media.get(p.id) ?? []).map((m) => toMediaView(m, p.crop_ratio, urls.get(m.source_path) ?? null, designed.has(m.id))),
  }));
}

export async function itemTitleMap(db: ServerSupabase, ids: (string | null)[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  if (!unique.length) return {};
  const { data } = await db.from("marketing_items").select("id,title").in("id", unique);
  return Object.fromEntries(((data ?? []) as { id: string; title: string }[]).map((r) => [r.id, r.title]));
}

// ---------------------------------------------------------------- rendering and approval

/**
 * Makes sure every image has an up-to-date final JPEG in the bucket (rendered from its original, ratio and crop),
 * and returns the rows with their final paths. Already rendered images are reused.
 */
export async function ensureFinals(db: ServerSupabase, post: Pick<PostRow, "id" | "crop_ratio">, media: MediaRow[]): Promise<MediaRow[]> {
  const bucket = db.storage.from(INSTAGRAM_BUCKET);
  const out: MediaRow[] = [];
  for (const m of media) {
    const crop = normalizeCrop(m.width, m.height, post.crop_ratio, m.crop);
    const key = finalKey(m.source_path, post.crop_ratio, crop);
    if (m.final_key === key && m.final_path) {
      out.push(m);
      continue;
    }
    const { data: blob, error: dlError } = await bucket.download(m.source_path);
    if (dlError || !blob) throw new Error("A photo's original couldn't be read from storage.");
    let jpeg: Buffer;
    try {
      jpeg = await renderFinal(new Uint8Array(await blob.arrayBuffer()), post.crop_ratio, crop);
    } catch {
      throw new Error("A photo couldn't be prepared for Instagram.");
    }
    const path = newFinalPath(post.id);
    const { error: upError } = await bucket.upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
    if (upError) throw new Error("The prepared photo couldn't be saved.");
    const { error } = await db.from("instagram_post_media").update({ final_path: path, final_key: key, crop }).eq("id", m.id);
    if (error) fail(error, "save the prepared photo");
    if (m.final_path) await bucket.remove([m.final_path]).catch(() => null);
    out.push({ ...m, crop, final_path: path, final_key: key });
  }
  return out;
}

/** Hash of exactly what is approved: format, ratio, caption and each rendered image in order. */
export function approvalHash(post: Pick<PostRow, "format" | "crop_ratio" | "caption">, media: Pick<MediaRow, "final_key">[]): string {
  return createHash("sha256")
    .update(JSON.stringify([post.format, post.crop_ratio, post.caption, media.map((m) => m.final_key ?? "")]))
    .digest("hex");
}

/** Names from emails, for "scheduled by sam". */
export function nameFromEmail(email: string | null | undefined): string | null {
  const name = (email ?? "").split("@")[0]?.trim();
  return name ? name.slice(0, 120) : null;
}
