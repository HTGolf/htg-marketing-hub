import type Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { errorResponse } from "@/lib/api-route";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured, runStructured } from "@/lib/ai/run";
import { SLIDE_DESIGNER_ROLE, aiDesignSchema, brandKitText, normalizeAiDesigns } from "@/lib/instagram/ai-design";
import { jsonError, requirePost } from "@/lib/instagram/api";
import { downloadFrom } from "@/lib/instagram/design-store";
import { INSTAGRAM_BUCKET, loadMedia } from "@/lib/instagram/store";

export const maxDuration = 120;

const bodySchema = z.object({
  brief: z.string().trim().max(800, "Keep the description under 800 characters.").default(""),
  /** Rebuild one of this post's existing (flat) slides in the brand fonts: Claude reads its words and layout. */
  rebuildMediaId: z.guid().nullable().default(null),
  /** How many photo frames each option should have. */
  photos: z.number().int().min(0).max(4).default(1),
  /** The current slide's words, so the options can reuse them. */
  currentText: z.array(z.string().max(600)).max(12).default([]),
});

/** Asks Claude for three complete slide designs in the brand look. Nothing is saved until the team picks one. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  if (!isAiConfigured()) return jsonError(503, AI_NOT_CONNECTED_MESSAGE, "config");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const { brief, photos, currentText, rebuildMediaId } = parsed.data;
  if (!rebuildMediaId && brief.length < 3) return jsonError(400, "Say what the slide is about.");
  try {
    const { data: vision } = await c.supabase.from("brand_vision").select("content").maybeSingle();
    let itemTitle = "";
    if (c.post.item_id) {
      const { data: item } = await c.supabase.from("marketing_items").select("title").eq("id", c.post.item_id).maybeSingle<{ title: string }>();
      itemTitle = item?.title ?? "";
    }
    const words = currentText.map((t) => t.trim()).filter(Boolean);
    let original: Anthropic.ImageBlockParam | null = null;
    if (rebuildMediaId) {
      const row = ((await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? []).find((m) => m.id === rebuildMediaId);
      if (!row) return jsonError(404, "That slide isn't in this post.");
      const bytes = await downloadFrom(c.supabase, INSTAGRAM_BUCKET, row.source_path);
      if (!bytes) return jsonError(400, "That slide couldn't be read.");
      const small = await sharp(bytes).rotate().resize({ width: 1024, height: 1280, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
      original = { type: "image", source: { type: "base64", media_type: "image/jpeg", data: small.toString("base64") } };
    }
    const ask = original
      ? [
          `REBUILD THE ATTACHED SLIDE. It is a flat image whose text is baked in. Recreate it as layers in the brand fonts: copy its words exactly (same wording, same line breaks where sensible), keep its layout, hierarchy and colours, but set every piece of text in the brand fonts above. Wherever it shows a photo, put a photo frame of that size and describe that photo (without any text) in photo_prompt. Option 1 is the faithful rebuild; options 2 and 3 keep the same words in the website look (ink, paper or red).`,
          brief ? `NOTES FROM THE TEAM: ${brief}` : "",
        ]
      : [`Design the slide.`, `WHAT IT'S ABOUT: ${brief}`, `PHOTO FRAMES PER OPTION: ${photos}`];
    const out = await runStructured({
      supabase: c.supabase,
      itemId: c.post.item_id,
      agent: "slide_designer",
      model: "sonnet",
      system: `${SLIDE_DESIGNER_ROLE}\n\n=== BRAND KIT ===\n${brandKitText(c.post.crop_ratio)}\n\n=== BRAND VISION ===\n${vision?.content ?? "(missing)"}`,
      user: withImage(original, [
        ...ask,
        itemTitle ? `CAMPAIGN: ${itemTitle}` : "",
        c.post.caption.trim() ? `POST CAPTION (for context): ${c.post.caption.trim().slice(0, 1200)}` : "",
        words.length ? `WORDS ON THE CURRENT SLIDE (reuse if they fit):\n${words.map((w) => `- ${w}`).join("\n")}` : "",
      ]
        .filter(Boolean)
        .join("\n\n")),
      schema: aiDesignSchema,
      maxTokens: 16000,
    });
    const options = normalizeAiDesigns(out, c.post.crop_ratio);
    if (!options.length) return jsonError(502, "The AI didn't come back with a usable design. Try describing the slide differently.");
    return NextResponse.json({ options });
  } catch (e) {
    return errorResponse(e, "design slide with AI");
  }
}

function withImage(image: Anthropic.ImageBlockParam | null, text: string): string | Anthropic.ContentBlockParam[] {
  return image ? [image, { type: "text", text }] : text;
}
