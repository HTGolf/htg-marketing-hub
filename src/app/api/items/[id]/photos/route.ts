import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireItem } from "@/lib/api-route";
import {
  DEFAULT_PHOTO_TAG,
  MAX_CAPTION,
  MAX_PHOTOS_PER_ITEM,
  PHOTO_BUCKET,
  PHOTO_TAGS,
  checkUploadedBytes,
  isOwnStoragePath,
} from "@/lib/photos";
import { PHOTO_COLUMNS, PHOTOS_SETUP_MESSAGE as SETUP_MESSAGE, imageSize, isMissingTable, listPhotos, toPhotoViews } from "@/lib/photos-data";
import type { ItemPhoto } from "@/lib/photos";


/** The item's photos with short-lived signed URLs. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireItem(ctx.params);
  if (!c.ok) return c.response;
  const result = await listPhotos(c.supabase, c.itemId, c.userId);
  if (!result.ok) return jsonError(result.missing ? 503 : 500, result.missing ? SETUP_MESSAGE : result.message, result.missing ? "setup" : undefined);
  return NextResponse.json({ photos: result.photos });
}

const confirmSchema = z.object({
  path: z.string().max(200),
  caption: z.string().trim().max(MAX_CAPTION, "Keep captions under 300 characters").default(""),
  tag: z.enum(PHOTO_TAGS).default(DEFAULT_PHOTO_TAG),
});

/**
 * Step two of an upload: the browser has put the file at a path this server handed out. The bytes are
 * checked here by content (type and size); anything that fails is deleted again.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireItem(ctx.params);
  if (!c.ok) return c.response;
  const parsed = confirmSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const { path, caption, tag } = parsed.data;
  if (!isOwnStoragePath(c.itemId, path)) return jsonError(400, "That upload doesn't belong to this item.");

  const bucket = c.supabase.storage.from(PHOTO_BUCKET);
  const discard = () => bucket.remove([path]).catch(() => null);

  const { data: existing, error: countError } = await c.supabase.from("item_photos").select("id,storage_path").eq("item_id", c.itemId);
  if (countError) {
    await discard();
    return isMissingTable(countError) ? jsonError(503, SETUP_MESSAGE, "setup") : jsonError(500, "Couldn't save the photo.");
  }
  if ((existing ?? []).some((r) => r.storage_path === path)) return jsonError(409, "That photo is already saved.");
  if ((existing ?? []).length >= MAX_PHOTOS_PER_ITEM) {
    await discard();
    return jsonError(409, `An item can have up to ${MAX_PHOTOS_PER_ITEM} photos. Delete one to add another.`);
  }

  const { data: blob, error: dlError } = await bucket.download(path);
  if (dlError || !blob) return jsonError(400, "The upload didn't arrive. Please try again.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const check = checkUploadedBytes(bytes);
  if (!check.ok) {
    await discard();
    return jsonError(422, check.error);
  }
  const { width, height } = await imageSize(bytes);
  const { data: row, error } = await c.supabase
    .from("item_photos")
    .insert({ item_id: c.itemId, storage_path: path, caption, tag, source: "upload", width, height, status: "ready" })
    .select(PHOTO_COLUMNS)
    .single();
  if (error || !row) {
    await discard();
    return jsonError(500, "Couldn't save the photo.");
  }
  const [view] = await toPhotoViews(c.supabase, [row as ItemPhoto], c.userId);
  return NextResponse.json({ photo: view });
}
