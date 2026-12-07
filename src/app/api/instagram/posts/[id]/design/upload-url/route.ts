import { NextResponse } from "next/server";
import { z } from "zod";
import { EDITABLE, instagramErrorResponse, jsonError, requirePost } from "@/lib/instagram/api";
import { newAssetPath } from "@/lib/instagram/design-store";
import { MAX_SOURCE_BYTES } from "@/lib/instagram/rules";
import { INSTAGRAM_BUCKET, newSourcePath } from "@/lib/instagram/store";
import { ALLOWED_IMAGE_TYPES, type AllowedImageType } from "@/lib/photos";

const bodySchema = z.object({
  /** "asset": a photo or logo to use inside a design. "slide": the finished slide the designer rendered. */
  kind: z.enum(["asset", "slide"]),
  type: z.enum(ALLOWED_IMAGE_TYPES),
  size: z.number().int().positive().max(MAX_SOURCE_BYTES),
});

/** A one-time signed upload link at a path this server chooses; the bytes are checked when the browser confirms. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  if (!EDITABLE.includes(c.post.status)) return jsonError(409, "This post can't be changed now.");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "That file can't be used: JPG, PNG or WebP up to 15 MB.");
  const { kind, type } = parsed.data;
  if (kind === "slide" && type !== "image/jpeg") return jsonError(400, "Slides are uploaded as JPEG.");
  try {
    const path = kind === "asset" ? newAssetPath(c.post.id, type as AllowedImageType) : newSourcePath(c.post.id, "image/jpeg");
    const { data, error } = await c.supabase.storage.from(INSTAGRAM_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return jsonError(500, "Couldn't start the upload. Please try again.");
    return NextResponse.json({ path: data.path, token: data.token });
  } catch (e) {
    return instagramErrorResponse(e, "design upload url");
  }
}
