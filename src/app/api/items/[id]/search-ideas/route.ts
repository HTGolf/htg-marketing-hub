import { NextResponse } from "next/server";
import { suggestSearchQueries } from "@/lib/ai/helpers";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { errorResponse, jsonError, requireItem } from "@/lib/api-route";
import { googleImagesUrl } from "@/lib/photos";

export const maxDuration = 60;

/** Six image-search ideas as Google Images links. The server never fetches Google. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireItem(ctx.params);
  if (!c.ok) return c.response;
  if (!isAiConfigured()) return jsonError(503, AI_NOT_CONNECTED_MESSAGE, "config");
  try {
    const queries = await suggestSearchQueries(c.supabase, c.itemId);
    if (!queries.length) return jsonError(502, "No search ideas came back. Please try again.");
    return NextResponse.json({ ideas: queries.map((q) => ({ query: q, url: googleImagesUrl(q) })) });
  } catch (e) {
    return errorResponse(e, "search ideas");
  }
}
