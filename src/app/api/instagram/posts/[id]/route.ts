import { NextResponse } from "next/server";
import { z } from "zod";
import { EDITABLE, instagramErrorResponse, jsonError, markEdited, postView, requirePost } from "@/lib/instagram/api";
import { MAX_CAPTION, captionLength, normalizeCrop } from "@/lib/instagram/rules";
import { INSTAGRAM_BUCKET, loadMedia } from "@/lib/instagram/store";
import type { Crop } from "@/lib/instagram/types";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  try {
    return NextResponse.json({ post: await postView(c.supabase, c.post.id) });
  } catch (e) {
    return instagramErrorResponse(e, "get post");
  }
}

const num = z.number().finite();
const patchSchema = z.object({
  format: z.enum(["feed", "carousel"], { message: "Choose feed photo or carousel" }),
  caption: z
    .string()
    .max(MAX_CAPTION * 2)
    .refine((v) => captionLength(v) <= MAX_CAPTION, { message: `Captions can be up to ${MAX_CAPTION.toLocaleString("en-US")} characters.` }),
  cropRatio: z.enum(["1:1", "4:5", "1.91:1"]),
  itemId: z.guid().nullable(),
  media: z.array(z.object({ id: z.guid(), crop: z.object({ x: num, y: num, w: num, h: num }) })).max(20),
});

const sameCrop = (a: Crop | null, b: Crop) => Boolean(a) && (["x", "y", "w", "h"] as const).every((k) => Math.abs(a![k] - b[k]) < 1e-6);

/**
 * Saves the composer: format, caption, ratio, linked item, photo order and crops. Changing what would be posted on
 * a scheduled post puts it back to draft, so it has to be approved (scheduled) again.
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const input = parsed.data;
  if (!EDITABLE.includes(c.post.status)) {
    const refused = await markEdited(c.supabase, c.post);
    return refused.ok ? jsonError(409, "Reload the page.") : refused.response;
  }
  try {
    if (input.itemId) {
      const { data } = await c.supabase.from("marketing_items").select("id").eq("id", input.itemId).maybeSingle();
      if (!data) return jsonError(400, "That item no longer exists.");
    }
    const rows = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    if (input.media.some((m) => !byId.has(m.id))) return jsonError(409, "A photo was removed in the meantime. Reload the page.");
    const ordered = [...input.media.map((m) => m.id), ...rows.filter((r) => !input.media.some((m) => m.id === r.id)).map((r) => r.id)];

    const updates: { id: string; position: number; crop: Crop }[] = [];
    for (const [position, id] of ordered.entries()) {
      const row = byId.get(id)!;
      const asked = input.media.find((m) => m.id === id)?.crop ?? row.crop;
      const crop = normalizeCrop(row.width, row.height, input.cropRatio, asked);
      if (row.position !== position || !sameCrop(row.crop, crop)) updates.push({ id, position, crop });
    }
    const contentChanged =
      updates.length > 0 || input.format !== c.post.format || input.caption !== c.post.caption || input.cropRatio !== c.post.crop_ratio;

    if (contentChanged) {
      const edited = await markEdited(c.supabase, c.post);
      if (!edited.ok) return edited.response;
    }
    const { data: saved, error } = await c.supabase
      .from("instagram_posts")
      .update({ format: input.format, caption: input.caption, crop_ratio: input.cropRatio, item_id: input.itemId, updated_at: new Date().toISOString() })
      .eq("id", c.post.id)
      .in("status", EDITABLE)
      .select("id");
    if (error) return jsonError(500, "Couldn't save the post.");
    if (!saved?.length) return jsonError(409, "This post is being published right now.");
    for (const u of updates) {
      await c.supabase.from("instagram_post_media").update({ position: u.position, crop: u.crop }).eq("id", u.id).eq("post_id", c.post.id);
    }
    return NextResponse.json({ post: await postView(c.supabase, c.post.id), unscheduled: contentChanged && c.post.status === "scheduled" });
  } catch (e) {
    return instagramErrorResponse(e, "save post");
  }
}

/** Deletes a draft or failed post and its files. Scheduled posts are unscheduled first; published ones stay as a record. */
export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  if (!["draft", "failed"].includes(c.post.status)) {
    return jsonError(409, c.post.status === "scheduled" ? "Unschedule the post before deleting it." : "This post can't be deleted.");
  }
  try {
    const rows = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? [];
    const { data, error } = await c.supabase.from("instagram_posts").delete().eq("id", c.post.id).in("status", ["draft", "failed"]).select("id");
    if (error) return jsonError(500, "Couldn't delete the post.");
    if (!data?.length) return jsonError(409, "This post changed in the meantime. Reload the page.");
    const paths = rows.flatMap((r) => [r.source_path, r.final_path].filter((p): p is string => Boolean(p)));
    if (paths.length) await c.supabase.storage.from(INSTAGRAM_BUCKET).remove(paths).catch(() => null);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return instagramErrorResponse(e, "delete post");
  }
}
