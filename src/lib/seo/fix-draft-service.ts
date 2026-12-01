/**
 * AI drafts for the Fix panel, on an explicit click only (Draft, or Draft all after its confirmation). The lightest
 * model tier, through the spend cap and logged in ai_usage as `seo_fix_draft`. Drafts are saved
 * (seo_fix_drafts) and reused while the store content they were written from is unchanged, so the same draft is
 * never paid for twice. A draft only fills the box: nothing is applied without Approve.
 */
import { HELPER_MODEL } from "@/lib/ai/helpers";
import { AI_NOT_CONNECTED_MESSAGE, AiConfigError, isAiConfigured, runStructuredWithUsage } from "@/lib/ai/run";
import { hashInput } from "@/lib/suggestions/hash";
import type { ServerSupabase } from "@/lib/supabase/server";
import { cleanFixDraft, draftSource, FIX_DRAFT_AGENT, fixDraftPrompt, fixDraftSchema, fixDraftSystem, imagesToDescribe } from "./fix-draft";
import { loadDraft, saveDraft } from "./fix-store";
import { canFixField, resourceForUrl, type FixField } from "./fix-targets";
import { loadLiveTarget, type AdminClient } from "./shopify-seo";

export type DraftResult =
  | { ok: true; draft: { text?: string; alts?: Record<string, string> }; saved: boolean; at: string; by: string | null }
  | { ok: false; status: number; error: string; code?: string };

export async function draftFix(
  ctx: { supabase: ServerSupabase; client: AdminClient; userId: string; userName: string | null; origin: string },
  input: { pageUrl: string; field: FixField; fresh?: boolean; keyword?: string | null },
): Promise<DraftResult> {
  const ref = resourceForUrl(input.pageUrl, ctx.origin);
  if (!ref || !canFixField(ref.type, input.field)) return { ok: false, status: 400, error: "This page can't be drafted for here." };
  const t = await loadLiveTarget(ctx.client, ref);
  if (!t) return { ok: false, status: 404, error: `Shopify has no ${ref.type} with the handle "${ref.handle}".`, code: "not_found" };
  if (input.field === "image_alt" && !imagesToDescribe(t.images).length) {
    return {
      ok: false,
      status: 409,
      error: "Every image on this item in Shopify already has alt text. The images the audit found are probably theme images: add their alt text in the theme editor.",
      code: "nothing",
    };
  }
  const hash = hashInput(draftSource(t, input.field, input.keyword));
  const saved = await loadDraft(ctx.supabase, t.id, input.field);
  if (saved && saved.source_hash === hash && !input.fresh) {
    return { ok: true, draft: saved.draft, saved: true, at: saved.created_at, by: saved.created_by_name };
  }
  if (!isAiConfigured()) throw new AiConfigError(AI_NOT_CONNECTED_MESSAGE);
  const { data: vision } = await ctx.supabase.from("brand_vision").select("content").maybeSingle<{ content: string }>();
  const out = await runStructuredWithUsage({
    supabase: ctx.supabase,
    itemId: null,
    agent: FIX_DRAFT_AGENT,
    model: HELPER_MODEL,
    system: fixDraftSystem(vision?.content),
    user: fixDraftPrompt(t, input.field, input.pageUrl, input.keyword),
    schema: fixDraftSchema,
    maxTokens: 2000,
  });
  const draft = cleanFixDraft(out.data, input.field, t);
  if (!draft) return { ok: false, status: 502, error: "The draft came back empty. Try again, or write it yourself." };
  await saveDraft(ctx.supabase, {
    resource_id: t.id,
    field: input.field,
    resource_type: t.type,
    page_url: input.pageUrl,
    draft,
    source_hash: hash,
    usage_id: out.usageId,
    created_by: ctx.userId,
    created_by_name: ctx.userName,
  });
  return { ok: true, draft, saved: false, at: new Date().toISOString(), by: ctx.userName };
}
