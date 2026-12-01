import { NextResponse } from "next/server";
import { draftPressRelease } from "@/lib/ai/press";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { errorResponse, jsonError } from "@/lib/api-route";
import { PRESS_COLUMNS } from "@/lib/seo/press-data";
import { requireSeo } from "@/lib/seo/route-helpers";

export const maxDuration = 60;

/**
 * "Draft with AI": one call on the cheapest model, saved straight onto the release. Only this button press
 * calls the model; opening the page shows the saved draft.
 */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireSeo(ctx.params);
  if (!c.ok) return c.response;
  if (!isAiConfigured()) return jsonError(503, AI_NOT_CONNECTED_MESSAGE, "config");
  const { data: row, error } = await c.supabase.from("seo_press_releases").select("id,topic,item_id").eq("id", c.id).maybeSingle();
  if (error || !row) return jsonError(404, "Press release not found.");
  if (!String(row.topic ?? "").trim() && !row.item_id) return jsonError(400, "Add a topic or link an item first, so the draft has something to say.");
  try {
    const draft = await draftPressRelease(c.supabase, { topic: String(row.topic ?? ""), itemId: (row.item_id as string | null) ?? null });
    const { data, error: saveErr } = await c.supabase
      .from("seo_press_releases")
      .update({ ...draft, drafted_at: new Date().toISOString() })
      .eq("id", c.id)
      .select(PRESS_COLUMNS)
      .single();
    if (saveErr) return jsonError(500, "The draft was written but couldn't be saved. Please try again.");
    return NextResponse.json({ release: data });
  } catch (e) {
    return errorResponse(e, "press draft");
  }
}
