import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, jsonError, requireItem } from "@/lib/api-route";
import { getImageProvider } from "@/lib/images";
import { advanceGeneration } from "@/lib/images/jobs";
import type { ItemPhoto } from "@/lib/photos";
import { PHOTO_COLUMNS, toPhotoViews } from "@/lib/photos-data";

export const maxDuration = 60;

/** Polled by the browser while an AI example is generating. Each call asks the provider once. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string; photoId: string }> }) {
  const params = await ctx.params;
  const c = await requireItem(Promise.resolve({ id: params.id }));
  if (!c.ok) return c.response;
  if (!z.guid().safeParse(params.photoId).success) return jsonError(404, "Photo not found.");
  const { data } = await c.supabase
    .from("item_photos")
    .select(PHOTO_COLUMNS)
    .eq("id", params.photoId)
    .eq("item_id", c.itemId)
    .maybeSingle();
  if (!data) return jsonError(404, "Photo not found.");
  try {
    const photo = await advanceGeneration(c.supabase, getImageProvider(), data as ItemPhoto);
    const [view] = await toPhotoViews(c.supabase, [photo], c.userId);
    return NextResponse.json({ photo: view });
  } catch (e) {
    return errorResponse(e, "example status");
  }
}
