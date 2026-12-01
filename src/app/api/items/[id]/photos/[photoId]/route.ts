import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireItem } from "@/lib/api-route";
import { MAX_CAPTION, PHOTO_BUCKET, PHOTO_TAGS, type ItemPhoto } from "@/lib/photos";
import { PHOTO_COLUMNS, toPhotoViews } from "@/lib/photos-data";

type Ctx = { params: Promise<{ id: string; photoId: string }> };

async function loadPhoto(ctx: Ctx) {
  const params = await ctx.params;
  const c = await requireItem(Promise.resolve({ id: params.id }));
  if (!c.ok) return { ok: false as const, response: c.response };
  if (!z.guid().safeParse(params.photoId).success) return { ok: false as const, response: jsonError(404, "Photo not found.") };
  const { data } = await c.supabase
    .from("item_photos")
    .select(PHOTO_COLUMNS)
    .eq("id", params.photoId)
    .eq("item_id", c.itemId)
    .maybeSingle();
  if (!data) return { ok: false as const, response: jsonError(404, "Photo not found.") };
  return { ok: true as const, c, photo: data as ItemPhoto };
}

const patchSchema = z
  .object({
    caption: z.string().trim().max(MAX_CAPTION, "Keep captions under 300 characters").optional(),
    tag: z.enum(PHOTO_TAGS).optional(),
  })
  .strict();

/** Caption and tag are team-editable. */
export async function PATCH(request: Request, ctx: Ctx) {
  const l = await loadPhoto(ctx);
  if (!l.ok) return l.response;
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const patch = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
  if (!Object.keys(patch).length) return jsonError(400, "Nothing to change");
  const { data, error } = await l.c.supabase.from("item_photos").update(patch).eq("id", l.photo.id).select(PHOTO_COLUMNS).single();
  if (error || !data) return jsonError(500, "Couldn't save the photo details.");
  const [view] = await toPhotoViews(l.c.supabase, [data as ItemPhoto], l.c.userId);
  return NextResponse.json({ photo: view });
}

/** Only the person who added a photo can delete it. */
export async function DELETE(_request: Request, ctx: Ctx) {
  const l = await loadPhoto(ctx);
  if (!l.ok) return l.response;
  if (l.photo.created_by !== l.c.userId) return jsonError(403, "Only the person who added this photo can delete it.");
  const { error } = await l.c.supabase.from("item_photos").delete().eq("id", l.photo.id);
  if (error) return jsonError(500, "Couldn't delete the photo.");
  if (l.photo.storage_path) {
    const { error: rmError } = await l.c.supabase.storage.from(PHOTO_BUCKET).remove([l.photo.storage_path]);
    if (rmError) console.error("[photos] stored file not removed");
  }
  return NextResponse.json({ ok: true });
}
