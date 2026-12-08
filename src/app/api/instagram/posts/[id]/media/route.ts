import { NextResponse } from "next/server";
import { z } from "zod";
import { instagramErrorResponse, jsonError, markEdited, postView, requirePost } from "@/lib/instagram/api";
import { inspectSource } from "@/lib/instagram/render";
import { MAX_CAROUSEL, cropAround } from "@/lib/instagram/rules";
import { INSTAGRAM_BUCKET, isOwnSourcePath, loadMedia, newSourcePath } from "@/lib/instagram/store";
import { PHOTO_BUCKET } from "@/lib/photos";

const bodySchema = z.union([z.object({ path: z.string().max(200) }), z.object({ photoId: z.guid() }), z.object({ mediaId: z.guid() })]);

/**
 * Adds a photo to the post: either an upload the browser has just put at a path this server handed out (checked
 * here by content and deleted if it fails), a copy of an item's reference photo, or a copy of a photo from another
 * Instagram post ("Choose saved photos").
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  const bucket = c.supabase.storage.from(INSTAGRAM_BUCKET);
  const body = parsed.data;
  const uploadedPath = "path" in body ? body.path : null;
  if (uploadedPath !== null && !isOwnSourcePath(c.post.id, uploadedPath)) return jsonError(400, "That upload doesn't belong to this post.");
  const discard = () => (uploadedPath ? bucket.remove([uploadedPath]).catch(() => null) : Promise.resolve(null));

  try {
    const edited = await markEdited(c.supabase, c.post);
    if (!edited.ok) {
      await discard();
      return edited.response;
    }
    const rows = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? [];
    if (uploadedPath && rows.some((r) => r.source_path === uploadedPath)) return jsonError(409, "That photo is already added.");
    if (rows.length >= MAX_CAROUSEL) {
      await discard();
      return jsonError(409, `A post can have up to ${MAX_CAROUSEL} photos.`);
    }

    let bytes: Uint8Array;
    let photoId: string | null = null;
    if (uploadedPath) {
      const { data: blob, error } = await bucket.download(uploadedPath);
      if (error || !blob) return jsonError(400, "The upload didn't arrive. Please try again.");
      bytes = new Uint8Array(await blob.arrayBuffer());
    } else if ("mediaId" in body) {
      const { data: other } = await c.supabase.from("instagram_post_media").select("id,post_id,source_path").eq("id", body.mediaId).maybeSingle<{ id: string; post_id: string; source_path: string }>();
      if (!other) return jsonError(404, "That photo isn't available any more.");
      const { data: blob, error } = await bucket.download(other.source_path);
      if (error || !blob) return jsonError(400, "That photo couldn't be read.");
      bytes = new Uint8Array(await blob.arrayBuffer());
    } else {
      photoId = (body as { photoId: string }).photoId;
      const { data: photo } = await c.supabase.from("item_photos").select("id,item_id,storage_path,status").eq("id", photoId).maybeSingle();
      if (!photo || photo.status !== "ready" || !photo.storage_path) return jsonError(404, "That reference photo isn't available.");
      const { data: blob, error } = await c.supabase.storage.from(PHOTO_BUCKET).download(String(photo.storage_path));
      if (error || !blob) return jsonError(400, "That reference photo couldn't be read.");
      bytes = new Uint8Array(await blob.arrayBuffer());
    }

    const check = await inspectSource(bytes);
    if (!check.ok) {
      await discard();
      return jsonError(422, check.error);
    }
    let path = uploadedPath;
    if (!path) {
      path = newSourcePath(c.post.id, check.type);
      const { error } = await bucket.upload(path, Buffer.from(bytes), { contentType: check.type, upsert: false });
      if (error) return jsonError(500, "The photo couldn't be copied.");
    }
    const { error } = await c.supabase.from("instagram_post_media").insert({
      post_id: c.post.id,
      position: rows.length,
      source: photoId ? "item_photo" : "upload",
      source_photo_id: photoId,
      source_path: path,
      width: check.width,
      height: check.height,
      crop: cropAround(check.width, check.height, c.post.crop_ratio),
    });
    if (error) {
      await bucket.remove([path]).catch(() => null);
      return jsonError(500, "Couldn't save the photo.");
    }
    // A second photo makes a feed post a carousel.
    if (rows.length >= 1 && c.post.format === "feed") {
      await c.supabase.from("instagram_posts").update({ format: "carousel" }).eq("id", c.post.id).eq("status", "draft");
    }
    return NextResponse.json({ post: await postView(c.supabase, c.post.id) });
  } catch (e) {
    await discard();
    return instagramErrorResponse(e, "add photo");
  }
}
