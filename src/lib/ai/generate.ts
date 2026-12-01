import type Anthropic from "@anthropic-ai/sdk";
import { plannerPhotoBlocks } from "@/lib/photos-data";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { MarketingItem } from "@/lib/types";
import { buildBrandGuardianSystem, buildBrandGuardianUser } from "./prompts/brand-guardian";
import { buildCreativeDirectorSystem, buildCreativeDirectorUser } from "./prompts/creative-director";
import { runStructured } from "./run";
import { SpendCapError } from "./spend-cap";
import { brandCheckSchema, creativeOutputSchema, type SectionKey } from "./schemas";

export interface GenerateOptions {
  sections: readonly SectionKey[];
  instruction?: string;
  deep?: boolean;
}

export interface GenerateResult {
  item: MarketingItem;
  /** Set when the automatic brand check could not run (e.g. cap reached). */
  brandCheckWarning?: string;
}

export async function generateForItem(
  supabase: ServerSupabase,
  itemId: string,
  opts: GenerateOptions,
): Promise<GenerateResult> {
  const { data: item, error } = await supabase
    .from("marketing_items")
    .select("*")
    .eq("id", itemId)
    .single<MarketingItem>();
  if (error || !item) throw new Error("Item not found.");

  const { data: vision, error: visionError } = await supabase
    .from("brand_vision")
    .select("content")
    .maybeSingle();
  if (visionError || !vision) throw new Error("Brand vision is missing. Add it on the Brand page.");

  // Reference photos (scaled down) go first as visual direction; the item text follows.
  const userText = buildCreativeDirectorUser(item, opts.sections, opts.instruction);
  const photos = await plannerPhotoBlocks(supabase, itemId).catch(() => []);
  const user: string | Anthropic.ContentBlockParam[] = photos.length
    ? [
        {
          type: "text",
          text: "REFERENCE PHOTOS FROM THE TEAM (visual direction only: use them to steer the plan, do not describe them back)",
        },
        ...photos,
        { type: "text", text: userText },
      ]
    : userText;

  const output = await runStructured({
    supabase,
    itemId,
    agent: "creative_director",
    model: opts.deep ? "opus" : "sonnet",
    system: buildCreativeDirectorSystem(vision.content),
    user,
    schema: creativeOutputSchema(opts.sections),
  });

  const update: Record<string, unknown> = {};
  for (const key of opts.sections) update[key] = (output as Record<string, unknown>)[key];

  const { data: saved, error: saveError } = await supabase
    .from("marketing_items")
    .update(update)
    .eq("id", itemId)
    .select("*")
    .single<MarketingItem>();
  if (saveError || !saved) throw new Error(`Could not save generated sections: ${saveError?.message}`);

  // Brand Guardian runs automatically after each generation.
  let brandCheckWarning: string | undefined;
  let finalItem = saved;
  try {
    const check = await runStructured({
      supabase,
      itemId,
      agent: "brand_guardian",
      model: "haiku",
      system: buildBrandGuardianSystem(vision.content),
      user: buildBrandGuardianUser(saved),
      schema: brandCheckSchema,
      maxTokens: 4000,
    });
    const { data: withCheck, error: checkSaveError } = await supabase
      .from("marketing_items")
      .update({ brand_check: check })
      .eq("id", itemId)
      .select("*")
      .single<MarketingItem>();
    if (checkSaveError) throw new Error(checkSaveError.message);
    if (withCheck) finalItem = withCheck;
  } catch (e) {
    brandCheckWarning =
      e instanceof SpendCapError
        ? e.message
        : `Sections saved, but the brand check failed: ${e instanceof Error ? e.message : "unknown error"}`;
  }

  return { item: finalItem, brandCheckWarning };
}
