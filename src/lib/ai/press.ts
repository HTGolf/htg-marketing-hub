/**
 * Press release draft: one structured call on the cheapest model, through the spend cap, logged in ai_usage as
 * "press". Runs only when someone presses "Draft with AI"; the result is saved and shown from the database after.
 */
import type { ServerSupabase } from "@/lib/supabase/server";
import type { MarketingItem } from "@/lib/types";
import { readSeoConfig } from "@/lib/seo/config";
import { buildBoilerplate, normalizePressDraft, pressDraftSchema, type PressDraft } from "@/lib/seo/press";
import { HELPER_MODEL } from "./helpers";
import { PRESS_ROLE } from "./prompts/press";
import { formatItemContext } from "./prompts/item-context";
import { runStructured } from "./run";

/** Pages from the newest finished audit that are live and indexable: the only allowed link targets. */
export async function auditedPageUrls(supabase: ServerSupabase): Promise<string[]> {
  const { data } = await supabase.from("seo_audits").select("pages").eq("status", "done").order("started_at", { ascending: false }).limit(1);
  const pages = (data?.[0]?.pages ?? []) as { finalUrl: string; status: number | null; html: boolean; noindex: boolean }[];
  return [...new Set(pages.filter((p) => p.status === 200 && p.html && !p.noindex).map((p) => p.finalUrl))].slice(0, 40);
}

export function dateLabel(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" }).format(now);
}

export async function draftPressRelease(
  supabase: ServerSupabase,
  args: { topic: string; itemId: string | null },
): Promise<PressDraft & { boilerplate: string }> {
  const cfg = readSeoConfig();
  const origin = cfg.ok ? cfg.origin : null;
  const [{ data: vision }, urls, item] = await Promise.all([
    supabase.from("brand_vision").select("content").maybeSingle(),
    auditedPageUrls(supabase),
    args.itemId
      ? supabase.from("marketing_items").select("*").eq("id", args.itemId).maybeSingle<MarketingItem>().then((r) => r.data)
      : Promise.resolve(null),
  ]);
  const brand = (vision?.content as string | undefined) ?? "";
  const pages = urls.length ? urls : origin ? [`${origin}/`] : [];
  const user = [
    `Today's date: ${dateLabel()}`,
    "",
    "TOPIC",
    args.topic.trim() || "(none given; use the item below)",
    item ? `\n${formatItemContext(item)}` : "",
    "",
    "SITE PAGES YOU MAY LINK TO (use only these exact addresses)",
    pages.length ? pages.map((u) => `- ${u}`).join("\n") : "(none)",
  ].join("\n");
  const out = await runStructured({
    supabase,
    itemId: args.itemId,
    agent: "press",
    model: HELPER_MODEL,
    system: `${PRESS_ROLE}\n\n=== BRAND VISION (the only source of facts about HTG) ===\n${brand || "(missing)"}`,
    user,
    schema: pressDraftSchema,
    maxTokens: 6000,
  });
  return { ...normalizePressDraft(out, { origin, knownUrls: pages }), boilerplate: buildBoilerplate(brand, cfg.ok ? cfg.siteUrl : null) };
}
