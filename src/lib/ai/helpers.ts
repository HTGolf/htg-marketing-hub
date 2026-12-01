/**
 * The cheap helper calls (cheapest model, structured output): clarifying questions before generating,
 * Google Images search ideas, and the prompt for an AI example image. Each goes through the spend cap and
 * is logged in ai_usage like every other call.
 */
import type { ServerSupabase } from "@/lib/supabase/server";
import type { MarketingItem } from "@/lib/types";
import { loadPhotoRows } from "@/lib/photos-data";
import {
  MAX_IMAGE_PROMPT,
  imagePromptSchema,
  intakeSchema,
  normalizeIntake,
  normalizeQueries,
  searchQueriesSchema,
  type IntakeResult,
} from "./helper-output";
import { IMAGE_PROMPT_ROLE, INTAKE_ROLE, SEARCH_ROLE } from "./prompts/helpers";
import { formatItemContext } from "./prompts/item-context";
import { runStructured } from "./run";

/** The cheapest model in models.ts, the one the Brand Guardian uses. */
export const HELPER_MODEL = "haiku" as const;

async function loadItem(supabase: ServerSupabase, itemId: string): Promise<MarketingItem> {
  const { data, error } = await supabase.from("marketing_items").select("*").eq("id", itemId).maybeSingle<MarketingItem>();
  if (error || !data) throw new Error("Item not found.");
  return data;
}

async function photoNotes(supabase: ServerSupabase, itemId: string) {
  const loaded = await loadPhotoRows(supabase, itemId).catch(() => null);
  if (!loaded || !loaded.ok) return [];
  return loaded.rows.filter((r) => r.status === "ready").map((r) => ({ tag: r.tag, caption: r.caption ?? "" }));
}

export async function runIntakeCheck(supabase: ServerSupabase, itemId: string): Promise<IntakeResult> {
  const item = await loadItem(supabase, itemId);
  const { data: vision } = await supabase.from("brand_vision").select("content").maybeSingle();
  const out = await runStructured({
    supabase,
    itemId,
    agent: "intake",
    model: HELPER_MODEL,
    system: `${INTAKE_ROLE}\n\n=== BRAND VISION ===\n${vision?.content ?? "(missing)"}`,
    user: `Check this item before planning.\n\n${formatItemContext(item, await photoNotes(supabase, itemId))}`,
    schema: intakeSchema,
    maxTokens: 4000,
  });
  return normalizeIntake(out, item.brief);
}

export async function suggestSearchQueries(supabase: ServerSupabase, itemId: string): Promise<string[]> {
  const item = await loadItem(supabase, itemId);
  const out = await runStructured({
    supabase,
    itemId,
    agent: "image_search",
    model: HELPER_MODEL,
    system: SEARCH_ROLE,
    user: `Write the 6 image-search queries for this item.\n\n${formatItemContext(item, await photoNotes(supabase, itemId))}`,
    schema: searchQueriesSchema,
    maxTokens: 3000,
  });
  return normalizeQueries(out.queries);
}

export async function writeImagePrompt(
  supabase: ServerSupabase,
  itemId: string,
  reference: { tag: string; caption: string } | null,
): Promise<string> {
  const item = await loadItem(supabase, itemId);
  const ref = reference
    ? `\n\nREFERENCE PHOTO TO BORROW DIRECTION FROM\n[${reference.tag}] ${reference.caption.trim() || "(no caption)"}`
    : "";
  const out = await runStructured({
    supabase,
    itemId,
    agent: "image_prompt",
    model: HELPER_MODEL,
    system: IMAGE_PROMPT_ROLE,
    user: `Write the image prompt for one example photo for this item.\n\n${formatItemContext(item)}${ref}`,
    schema: imagePromptSchema,
    maxTokens: 3000,
  });
  return out.prompt.replace(/\s+/g, " ").trim().slice(0, MAX_IMAGE_PROMPT);
}
