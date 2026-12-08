import type Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, jsonError } from "@/lib/api-route";
import { AI_NOT_CONNECTED_MESSAGE, AiConfigError, isAiConfigured, runStructuredWithUsage } from "@/lib/ai/run";
import { AI_BRIEF_MAX, AI_POST_AGENT, AI_POST_MAX_PHOTOS, aiPostIntro, aiPostSchema, aiPostSystem, cleanAiPost } from "@/lib/instagram/ai-post";
import { EDITABLE, requirePost } from "@/lib/instagram/api";
import { INSTAGRAM_BUCKET, loadMedia } from "@/lib/instagram/store";
import { plannerCopy } from "@/lib/photos-data";

export const maxDuration = 120;

const bodySchema = z.object({ brief: z.string().max(AI_BRIEF_MAX * 2).default("") });

/**
 * "Build with AI": sends the post's photos (small JPEG copies, at most 1024 px) with the team's note, the linked item
 * and the brand voice to Claude, and returns its proposal (captions, order, crop shape and centres, photos to leave
 * out). Only on an explicit click; spend cap and ai_usage like every AI call. Saves nothing: the composer applies the
 * proposal the person picks, through the normal save.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Keep the note under 600 characters.");
  if (!EDITABLE.includes(c.post.status)) return jsonError(409, "This post can't be changed now.");
  try {
    if (!isAiConfigured()) throw new AiConfigError(AI_NOT_CONNECTED_MESSAGE);
    const rows = ((await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? []).slice(0, AI_POST_MAX_PHOTOS);
    if (!rows.length) return jsonError(409, "Add or pick at least one photo first.");

    const bucket = c.supabase.storage.from(INSTAGRAM_BUCKET);
    const copies = await Promise.all(
      rows.map(async (r) => {
        try {
          const { data, error } = await bucket.download(r.source_path);
          if (error || !data) return null;
          return await plannerCopy(new Uint8Array(await data.arrayBuffer()));
        } catch {
          return null;
        }
      }),
    );
    const sent = rows.filter((_, i) => copies[i]);
    if (!sent.length) return jsonError(502, "The photos couldn't be read from storage. Try again.");

    let item: { title: string; idea: string } | null = null;
    if (c.post.item_id) {
      const { data } = await c.supabase.from("marketing_items").select("title,idea").eq("id", c.post.item_id).maybeSingle<{ title: string; idea: string | null }>();
      if (data) item = { title: data.title, idea: data.idea ?? "" };
    }
    const { data: vision } = await c.supabase.from("brand_vision").select("content").maybeSingle<{ content: string }>();

    const blocks: Anthropic.ContentBlockParam[] = [{ type: "text", text: aiPostIntro({ count: sent.length, brief: parsed.data.brief, item }) }];
    let k = 0;
    rows.forEach((r, i) => {
      const copy = copies[i];
      if (!copy) return;
      k += 1;
      blocks.push({ type: "text", text: `Photo ${k} (${r.width} × ${r.height} px)` });
      blocks.push({ type: "image", source: { type: "base64", media_type: copy.mediaType, data: copy.data } });
    });

    const out = await runStructuredWithUsage({
      supabase: c.supabase,
      itemId: c.post.item_id,
      agent: AI_POST_AGENT,
      // Sonnet: it has to look closely at the photos; small copies keep the images cheap (about a few cents a post).
      model: "sonnet",
      system: aiPostSystem(vision?.content),
      user: blocks,
      schema: aiPostSchema,
      maxTokens: 6000,
    });
    const proposal = cleanAiPost(out.data, sent.map((r) => r.id));
    if (!proposal) return jsonError(502, "The AI came back without a usable post. Try again.");
    const skipped = rows.length - sent.length;
    return NextResponse.json({ proposal, skipped });
  } catch (e) {
    return errorResponse(e, "instagram ai build");
  }
}
