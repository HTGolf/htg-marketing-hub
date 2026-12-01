/** One marketing item: its brief, plan sections and status. */
import { z } from "zod";
import { cleanBrief } from "@/lib/brief";
import { shotTotals } from "@/lib/shots";
import type { MarketingItem } from "@/lib/types";
import type { ScopeInput, SuggestionScope } from "../scope";

const short = (s: string | null | undefined, max = 400) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t ? (t.length > max ? `${t.slice(0, max)}…` : t) : null;
};

/** The item as a compact summary. Leaves out timestamps and ids so only real changes change the hash. */
export function itemInput(item: MarketingItem): ScopeInput {
  const shots = item.shot_list ?? null;
  const totals = shotTotals(shots);
  return {
    itemId: item.id,
    summary: {
      item: {
        title: item.title,
        category: item.category,
        product_line: item.product_line,
        status: item.status,
        idea: short(item.idea, 1200),
        shoot_date: item.shoot_date,
        shoot_location: short(item.shoot_location, 200),
        deliverables: short(item.deliverables, 300),
      },
      brief: cleanBrief(item.brief) ?? "no brief yet",
      plan: {
        concept: item.concept
          ? {
              hook: short(item.concept.hook, 300),
              key_message: short(item.concept.key_message, 300),
              call_to_action: short(item.concept.call_to_action, 120),
              proof: short(item.concept.proof, 300),
            }
          : "not written yet",
        locations: item.locations?.length ? item.locations.map((l) => short(l.name, 120)) : "not written yet",
        shot_list: shots?.length
          ? {
              shots: totals.count,
              must_have_shots: totals.mustCount,
              minutes_must_have: totals.must,
              minutes_total: totals.total,
              scenes: [...new Set(shots.map((s) => short(s.scene, 80)))].slice(0, 12),
            }
          : "not written yet",
        brand_check: item.brand_check
          ? { verdict: item.brand_check.verdict, notes: item.brand_check.notes.slice(0, 6).map((n) => short(n.issue, 200)) }
          : "not run yet",
      },
    },
  };
}

export const itemScope: SuggestionScope = {
  about: "one marketing item (brief, plan and status)",
  guidance:
    "Suggest how to make this piece of marketing better and get it live: gaps in the brief (goal, audience, key message, placements), whether the concept and shot list serve the goal, brand check flags to fix, and the next step for its status and shoot date. Quote the item's own words or counts when you cite something.",
  normalizeKey(key) {
    return z.guid().safeParse(key).success ? key.toLowerCase() : null;
  },
  async buildInput(supabase, key) {
    const { data } = await supabase.from("marketing_items").select("*").eq("id", key).maybeSingle<MarketingItem>();
    return data ? itemInput(data) : null;
  },
};
