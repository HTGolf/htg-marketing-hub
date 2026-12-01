import { NextResponse } from "next/server";
import { z } from "zod";
import { writeImagePrompt } from "@/lib/ai/helpers";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { errorResponse, jsonError, requireItem } from "@/lib/api-route";

export const maxDuration = 60;

const bodySchema = z.object({ referenceId: z.guid().nullable().optional() });

/** Drafts the image prompt (cheapest model). The team can edit it before anything is generated. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireItem(ctx.params);
  if (!c.ok) return c.response;
  if (!isAiConfigured()) return jsonError(503, AI_NOT_CONNECTED_MESSAGE, "config");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  let reference: { tag: string; caption: string } | null = null;
  if (parsed.data.referenceId) {
    const { data } = await c.supabase
      .from("item_photos")
      .select("tag,caption")
      .eq("id", parsed.data.referenceId)
      .eq("item_id", c.itemId)
      .maybeSingle();
    if (data) reference = { tag: String(data.tag), caption: String(data.caption ?? "") };
  }
  try {
    const prompt = await writeImagePrompt(c.supabase, c.itemId, reference);
    if (!prompt) return jsonError(502, "No prompt came back. Please try again.");
    return NextResponse.json({ prompt });
  } catch (e) {
    return errorResponse(e, "image prompt");
  }
}
