/**
 * "Find what we can learn": AI takeaways on one competitor, on an explicit click only. Through the spend cap and
 * logged in ai_usage as `seo_competitor_takeaways`. Saved on the competitor's run and reused while neither audit
 * changed, so the same comparison is never paid for twice (unless someone asks to write them again).
 */
import { AI_NOT_CONNECTED_MESSAGE, AiConfigError, isAiConfigured, runStructuredWithUsage } from "@/lib/ai/run";
import { hashInput } from "@/lib/suggestions/hash";
import type { ServerSupabase } from "@/lib/supabase/server";
import { compareAudits } from "./compare";
import { loadCompetitorDetail, loadLatestOwnAudit, saveTakeaways, type SavedTakeaways } from "./competitor-store";
import { cleanTakeaways, TAKEAWAYS_AGENT, TAKEAWAYS_MODEL, takeawaysInput, takeawaysPrompt, takeawaysSchema, takeawaysSystem } from "./competitor-takeaways";

export type TakeawaysResult = { ok: true; takeaways: SavedTakeaways; reused: boolean } | { ok: false; status: number; error: string; code?: string };

export async function writeTakeaways(
  ctx: { supabase: ServerSupabase; userName: string | null },
  competitorId: string,
  opts: { fresh?: boolean } = {},
): Promise<TakeawaysResult> {
  const detail = await loadCompetitorDetail(ctx.supabase, competitorId);
  if (!detail.ok) return { ok: false, status: detail.missing ? 503 : 500, error: detail.message, code: detail.missing ? "setup" : undefined };
  if (!detail.data) return { ok: false, status: 404, error: "That competitor no longer exists." };
  const { entry, audit } = detail.data;
  if (!audit) return { ok: false, status: 409, error: `Grade ${entry.competitor.name} first.` };
  const ours = await loadLatestOwnAudit(ctx.supabase);
  if (!ours) return { ok: false, status: 409, error: "Run the Site audit on our store first, so there is something to compare with." };

  const comparison = compareAudits(ours, audit);
  const input = takeawaysInput({ competitorName: entry.competitor.name, ours, theirs: audit, comparison });
  const hash = hashInput(input);
  if (audit.takeaways && audit.takeaways.hash === hash && !opts.fresh) return { ok: true, takeaways: audit.takeaways, reused: true };

  if (!isAiConfigured()) throw new AiConfigError(AI_NOT_CONNECTED_MESSAGE);
  const out = await runStructuredWithUsage({
    supabase: ctx.supabase,
    itemId: null,
    agent: TAKEAWAYS_AGENT,
    model: TAKEAWAYS_MODEL,
    system: takeawaysSystem(),
    user: takeawaysPrompt(input),
    schema: takeawaysSchema,
    maxTokens: 12000,
  });
  const takeaways = cleanTakeaways(out.data, input.competitor.sample_pages.map((p) => p.url));
  if (!takeaways.items.length && !takeaways.summary) {
    return { ok: false, status: 502, error: "The takeaways came back empty. Try again." };
  }
  const at = await saveTakeaways(ctx.supabase, audit.id, { takeaways, hash, usageId: out.usageId, by: ctx.userName });
  return { ok: true, takeaways: { data: takeaways, hash, at, by: ctx.userName }, reused: false };
}
