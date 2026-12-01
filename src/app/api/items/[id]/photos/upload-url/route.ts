import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireItem } from "@/lib/api-route";
import {
  MAX_PHOTOS_PER_ITEM,
  PHOTO_BUCKET,
  checkDeclaredFile,
  newStoragePath,
  remainingSlots,
  type AllowedImageType,
} from "@/lib/photos";
import { PHOTOS_SETUP_MESSAGE, isMissingTable } from "@/lib/photos-data";

const bodySchema = z.object({
  files: z
    .array(z.object({ name: z.string().max(300), type: z.string().max(100), size: z.number().int().nonnegative() }))
    .min(1)
    .max(MAX_PHOTOS_PER_ITEM),
});

/**
 * Step one of an upload: one signed upload URL per acceptable file, at a path this server chooses. Files go
 * straight to the private bucket (so large photos never pass through this function), and are checked by
 * content when the browser confirms them.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireItem(ctx.params);
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");

  const { data: rows, error } = await c.supabase.from("item_photos").select("id").eq("item_id", c.itemId);
  if (error) {
    return isMissingTable(error)
      ? jsonError(503, PHOTOS_SETUP_MESSAGE, "setup")
      : jsonError(500, "Couldn't start the upload.");
  }
  let slots = remainingSlots(rows?.length ?? 0);
  const bucket = c.supabase.storage.from(PHOTO_BUCKET);
  const uploads: ({ index: number; path: string; token: string } | { index: number; error: string })[] = [];
  for (const [index, file] of parsed.data.files.entries()) {
    const check = checkDeclaredFile(file);
    if (!check.ok) {
      uploads.push({ index, error: check.error });
      continue;
    }
    if (slots <= 0) {
      uploads.push({ index, error: `${file.name || "This photo"} wasn't added: an item can have up to ${MAX_PHOTOS_PER_ITEM} photos.` });
      continue;
    }
    const path = newStoragePath(c.itemId, file.type as AllowedImageType);
    const { data, error: signError } = await bucket.createSignedUploadUrl(path);
    if (signError || !data) {
      uploads.push({ index, error: `${file.name || "This photo"} couldn't be uploaded. Please try again.` });
      continue;
    }
    slots -= 1;
    uploads.push({ index, path: data.path, token: data.token });
  }
  return NextResponse.json({ uploads });
}
