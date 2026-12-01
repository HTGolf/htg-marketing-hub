import { NextResponse } from "next/server";
import { z } from "zod";
import { EDITABLE, instagramErrorResponse, jsonError, requirePost } from "@/lib/instagram/api";
import { MAX_CAROUSEL, MAX_SOURCE_BYTES } from "@/lib/instagram/rules";
import { INSTAGRAM_BUCKET, loadMedia, newSourcePath } from "@/lib/instagram/store";
import { ALLOWED_IMAGE_TYPES, type AllowedImageType } from "@/lib/photos";

const bodySchema = z.object({
  files: z
    .array(z.object({ name: z.string().max(300), type: z.string().max(100), size: z.number().int().nonnegative() }))
    .min(1)
    .max(MAX_CAROUSEL),
});

/**
 * Step one of an upload: a one-time signed upload link per acceptable file, at a path this server chooses. The
 * browser uploads straight to the private bucket; the bytes are checked when it confirms each file.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  if (!EDITABLE.includes(c.post.status)) return jsonError(409, "This post can't be changed now.");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  try {
    const existing = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id)?.length ?? 0;
    let slots = Math.max(0, MAX_CAROUSEL - existing);
    const bucket = c.supabase.storage.from(INSTAGRAM_BUCKET);
    const uploads: ({ index: number; path: string; token: string } | { index: number; error: string })[] = [];
    for (const [index, file] of parsed.data.files.entries()) {
      const name = file.name || "This photo";
      if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
        uploads.push({ index, error: `${name} isn't a JPG, PNG or WebP image.` });
        continue;
      }
      if (file.size <= 0 || file.size > MAX_SOURCE_BYTES) {
        uploads.push({ index, error: file.size <= 0 ? `${name} is empty.` : `${name} is over 15 MB.` });
        continue;
      }
      if (slots <= 0) {
        uploads.push({ index, error: `${name} wasn't added: a post can have up to ${MAX_CAROUSEL} photos.` });
        continue;
      }
      const path = newSourcePath(c.post.id, file.type as AllowedImageType);
      const { data, error } = await bucket.createSignedUploadUrl(path);
      if (error || !data) {
        uploads.push({ index, error: `${name} couldn't be uploaded. Please try again.` });
        continue;
      }
      slots -= 1;
      uploads.push({ index, path: data.path, token: data.token });
    }
    return NextResponse.json({ uploads });
  } catch (e) {
    return instagramErrorResponse(e, "upload url");
  }
}
