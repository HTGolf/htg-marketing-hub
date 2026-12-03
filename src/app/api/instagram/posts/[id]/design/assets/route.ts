import { NextResponse } from "next/server";
import { z } from "zod";
import { EDITABLE, instagramErrorResponse, jsonError, requirePost } from "@/lib/instagram/api";
import { downloadFrom, isOwnAssetPath, newAssetPath, signDesignPaths, storeAsset } from "@/lib/instagram/design-store";
import { INSTAGRAM_BUCKET, loadMedia } from "@/lib/instagram/store";
import { PHOTO_BUCKET, sniffImageType } from "@/lib/photos";

export const maxDuration = 60;

const bodySchema = z.union([
  z.object({ path: z.string().max(200) }),
  z.object({ photoId: z.guid() }),
  z.object({ mediaId: z.guid() }),
]);

/**
 * Makes an image usable in this post's designs and returns its size and a link to draw it:
 * - `path`: an upload the browser just put at a path from …/design/upload-url (checked here, removed if bad);
 * - `photoId`: a copy of a marketing item's reference photo (any item, including AI photos);
 * - `mediaId`: a copy of one of this post's photos (the original, uncropped).
 * Copies keep designs working if the original is deleted later.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  if (!EDITABLE.includes(c.post.status)) return jsonError(409, "This post can't be changed now.");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  const body = parsed.data;
  const bucket = c.supabase.storage.from(INSTAGRAM_BUCKET);
  try {
    let bytes: Uint8Array | null;
    let path: string;
    if ("path" in body) {
      if (!isOwnAssetPath(c.post.id, body.path)) return jsonError(400, "That upload doesn't belong to this post.");
      bytes = await downloadFrom(c.supabase, INSTAGRAM_BUCKET, body.path);
      if (!bytes) return jsonError(400, "The upload didn't arrive. Please try again.");
      path = body.path;
    } else if ("photoId" in body) {
      const { data: photo } = await c.supabase.from("item_photos").select("id,storage_path,status").eq("id", body.photoId).maybeSingle();
      if (!photo || photo.status !== "ready" || !photo.storage_path) return jsonError(404, "That reference photo isn't available.");
      bytes = await downloadFrom(c.supabase, PHOTO_BUCKET, String(photo.storage_path));
      if (!bytes) return jsonError(400, "That reference photo couldn't be read.");
      path = newAssetPath(c.post.id, sniffImageType(bytes) ?? "image/jpeg");
    } else {
      const row = ((await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? []).find((m) => m.id === body.mediaId);
      if (!row) return jsonError(404, "That photo isn't in this post.");
      bytes = await downloadFrom(c.supabase, INSTAGRAM_BUCKET, row.source_path);
      if (!bytes) return jsonError(400, "That photo couldn't be read.");
      path = newAssetPath(c.post.id, sniffImageType(bytes) ?? "image/jpeg");
    }
    const stored = await storeAsset(c.supabase, path, bytes);
    if ("error" in stored) {
      if ("path" in body) await bucket.remove([body.path]).catch(() => null);
      return jsonError(422, stored.error);
    }
    const urls = await signDesignPaths(c.supabase, [stored.path]);
    return NextResponse.json({ src: stored, url: urls[stored.path] ?? null });
  } catch (e) {
    return instagramErrorResponse(e, "design asset");
  }
}
