import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, jsonError, requireItem } from "@/lib/api-route";
import { IMAGES_NOT_CONNECTED_MESSAGE, getImageProvider } from "@/lib/images";
import { startGeneration } from "@/lib/images/jobs";
import { MAX_IMAGE_PROMPT } from "@/lib/ai/helper-output";
import { DEFAULT_PHOTO_TAG, MAX_CAPTION, PHOTO_TAGS } from "@/lib/photos";
import { toPhotoViews } from "@/lib/photos-data";

export const maxDuration = 60;

const bodySchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(10, "Write a little more in the prompt.")
    .max(MAX_IMAGE_PROMPT, `Keep the prompt under ${MAX_IMAGE_PROMPT} characters.`),
  aspectRatio: z.enum(["3:2", "1:1", "9:16"]).default("3:2"),
  caption: z.string().trim().max(MAX_CAPTION).default(""),
  tag: z.enum(PHOTO_TAGS).default(DEFAULT_PHOTO_TAG),
});

/** Starts an AI example image. Usually returns a "generating" photo that the browser then polls. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireItem(ctx.params);
  if (!c.ok) return c.response;
  const provider = getImageProvider();
  if (!provider) return jsonError(503, IMAGES_NOT_CONNECTED_MESSAGE, "images_config");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const { prompt, aspectRatio, caption, tag } = parsed.data;
  try {
    const photo = await startGeneration({
      supabase: c.supabase,
      provider,
      itemId: c.itemId,
      request: { prompt, aspectRatio },
      caption: caption || "AI example",
      tag,
    });
    const [view] = await toPhotoViews(c.supabase, [photo], c.userId);
    return NextResponse.json({ photo: view });
  } catch (e) {
    return errorResponse(e, "example generate");
  }
}
