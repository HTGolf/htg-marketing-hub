import { NextResponse } from "next/server";
import { z } from "zod";
import { instagramErrorResponse, jsonError, markEdited, postView, requirePost } from "@/lib/instagram/api";
import { INSTAGRAM_BUCKET, loadMedia } from "@/lib/instagram/store";

/** Removes a photo from the post (and its files). The remaining photos keep their order. */
export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string; mediaId: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const { mediaId } = await ctx.params;
  if (!z.guid().safeParse(mediaId).success) return jsonError(404, "Photo not found.");
  try {
    const rows = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? [];
    const row = rows.find((r) => r.id === mediaId);
    if (!row) return jsonError(404, "Photo not found.");
    const edited = await markEdited(c.supabase, c.post);
    if (!edited.ok) return edited.response;
    const { error } = await c.supabase.from("instagram_post_media").delete().eq("id", mediaId).eq("post_id", c.post.id);
    if (error) return jsonError(500, "Couldn't remove the photo.");
    const rest = rows.filter((r) => r.id !== mediaId);
    for (const [position, r] of rest.entries()) {
      if (r.position !== position) await c.supabase.from("instagram_post_media").update({ position }).eq("id", r.id);
    }
    await c.supabase.storage
      .from(INSTAGRAM_BUCKET)
      .remove([row.source_path, row.final_path].filter((p): p is string => Boolean(p)))
      .catch(() => null);
    return NextResponse.json({ post: await postView(c.supabase, c.post.id) });
  } catch (e) {
    return instagramErrorResponse(e, "remove photo");
  }
}
