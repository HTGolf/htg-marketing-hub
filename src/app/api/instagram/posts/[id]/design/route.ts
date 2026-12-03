import { NextResponse } from "next/server";
import { z } from "zod";
import { instagramErrorResponse, jsonError, markEdited, postView, requirePost } from "@/lib/instagram/api";
import { DESIGN_SETUP_MESSAGE, checkDesign, isMissingDesign } from "@/lib/instagram/design-store";
import { inspectSource } from "@/lib/instagram/render";
import { MAX_CAROUSEL, OUTPUT_SIZE, cropAround } from "@/lib/instagram/rules";
import { INSTAGRAM_BUCKET, isOwnSourcePath, loadMedia } from "@/lib/instagram/store";

export const maxDuration = 60;

const bodySchema = z.object({
  /** The rendered slide, uploaded to a path from …/design/upload-url (kind "slide"). */
  path: z.string().max(200),
  design: z.unknown(),
  /** Replace this photo (editing a designed slide) instead of adding a new one. */
  mediaId: z.guid().nullish(),
});

/**
 * Saves a slide from the designer: the rendered JPEG becomes the photo's original (so preview, crop, download,
 * schedule and publish treat it like any photo), and the layers are kept so it can be edited again.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  const { path, mediaId } = parsed.data;
  if (!isOwnSourcePath(c.post.id, path)) return jsonError(400, "That upload doesn't belong to this post.");
  const bucket = c.supabase.storage.from(INSTAGRAM_BUCKET);
  let kept = false;
  const discard = () => (kept ? Promise.resolve(null) : bucket.remove([path]).catch(() => null));
  const checked = checkDesign(c.post.id, parsed.data.design);
  if (!checked.ok) {
    await discard();
    return jsonError(400, checked.error);
  }

  try {
    const edited = await markEdited(c.supabase, c.post);
    if (!edited.ok) {
      await discard();
      return edited.response;
    }
    const rows = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? [];
    const existing = mediaId ? rows.find((r) => r.id === mediaId) : null;
    if (mediaId && !existing) {
      await discard();
      return jsonError(404, "That slide isn't in this post any more.");
    }
    if (!existing && rows.length >= MAX_CAROUSEL) {
      await discard();
      return jsonError(409, `A post can have up to ${MAX_CAROUSEL} photos.`);
    }
    const { data: blob, error: dlError } = await bucket.download(path);
    if (dlError || !blob) return jsonError(400, "The slide didn't arrive. Please try again.");
    const check = await inspectSource(new Uint8Array(await blob.arrayBuffer()));
    if (!check.ok || check.type !== "image/jpeg") {
      await discard();
      return jsonError(422, check.ok ? "Slides are uploaded as JPEG." : check.error);
    }
    const out = OUTPUT_SIZE[c.post.crop_ratio];
    const crop = cropAround(check.width, check.height, c.post.crop_ratio);
    const fields = { source: "upload" as const, source_photo_id: null, source_path: path, width: check.width, height: check.height, crop, design: checked.design };

    let savedId: string;
    if (existing) {
      const { error } = await c.supabase
        .from("instagram_post_media")
        .update({ ...fields, final_path: null, final_key: null, ig_container_id: null })
        .eq("id", existing.id)
        .eq("post_id", c.post.id);
      if (error) {
        await discard();
        return isMissingDesign(error) ? jsonError(503, DESIGN_SETUP_MESSAGE, "setup") : jsonError(500, "Couldn't save the slide.");
      }
      kept = true;
      await bucket.remove([existing.source_path, existing.final_path].filter((p): p is string => Boolean(p))).catch(() => null);
      savedId = existing.id;
    } else {
      const { data, error } = await c.supabase
        .from("instagram_post_media")
        .insert({ post_id: c.post.id, position: rows.length, ...fields })
        .select("id")
        .single();
      if (error || !data) {
        await discard();
        return isMissingDesign(error) ? jsonError(503, DESIGN_SETUP_MESSAGE, "setup") : jsonError(500, "Couldn't save the slide.");
      }
      kept = true;
      savedId = String(data.id);
      if (rows.length >= 1 && c.post.format === "feed") {
        await c.supabase.from("instagram_posts").update({ format: "carousel" }).eq("id", c.post.id).eq("status", "draft");
      }
    }
    return NextResponse.json({
      post: await postView(c.supabase, c.post.id),
      mediaId: savedId,
      size: { width: check.width, height: check.height, expected: out },
    });
  } catch (e) {
    await discard();
    return instagramErrorResponse(e, "save design");
  }
}
