/**
 * What each agent starts from. Reads only, never calls a model.
 *
 * Scheduled runs: a compact, deterministic summary of the agent's scope plus the task. It is hashed; when the hash
 * equals the last finished scheduled run's, the run is skipped with no model calls. The summary leaves out ids
 * and timestamps that change without the data changing.
 *
 * Manual runs on an item: the item's summary (the same one its saved suggestions use) goes in as data, so the
 * agent does not spend a step fetching it.
 */
import { performanceSnapshot } from "@/lib/assistant/performance";
import { addDays as calAddDays, entryToItem, overlaps } from "@/lib/calendar";
import { loadEntries } from "@/lib/calendar-data";
import { latestAuditSummary } from "@/lib/seo/store";
import { seoInput } from "@/lib/suggestions/scopes/seo";
import { itemInput } from "@/lib/suggestions/scopes/item";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { MarketingItem } from "@/lib/types";
import type { AgentId } from "./registry";
import type { Report } from "./types";
import { teamDate } from "./schedule";

export interface ScheduledInput {
  task: string;
  /** Hashed for the skip check and sent to the agent as data. */
  data: Record<string, unknown>;
  /** Set when there is nothing to work from: the run is skipped with this note and no model call. */
  nothingNote?: string | null;
}

const short = (s: string | null | undefined, max = 300) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t ? (t.length > max ? `${t.slice(0, max)}…` : t) : null;
};

const ITEM_COLUMNS = "id,title,category,product_line,status,idea,shoot_date,brief,concept,shot_list,updated_at";

async function itemsInStatus(db: ServerSupabase, statuses: string[], limit = 15) {
  const { data, error } = await db.from("marketing_items").select(ITEM_COLUMNS).in("status", statuses).order("updated_at", { ascending: false }).limit(limit);
  if (error) throw new Error(`Could not read items: ${error.message}`);
  return (data ?? []) as Pick<MarketingItem, "id" | "title" | "category" | "product_line" | "status" | "idea" | "shoot_date" | "brief" | "concept" | "shot_list">[];
}

async function upcomingCalendar(db: ServerSupabase, today: string, days: number) {
  const loaded = await loadEntries(db);
  if (!loaded.ok) return { entries: [], note: loaded.missing ? "The calendar isn't set up." : "The calendar could not be read." };
  const until = calAddDays(today, days - 1);
  const entries = loaded.entries
    .filter((e) => overlaps(entryToItem(e), today, until) && e.status !== "Done")
    .slice(0, 30)
    .map((e) => ({ title: e.title, channel: e.channel, start_date: e.start_date, end_date: e.end_date, status: e.status, notes: short(e.notes, 200), item_id: e.item_id }));
  return { entries, note: null };
}

export async function scheduledInput(db: ServerSupabase, agentId: AgentId, now = new Date()): Promise<ScheduledInput | null> {
  const today = teamDate(now);
  switch (agentId) {
    case "ideas": {
      const items = await itemsInStatus(db, ["Idea", "Planned"]);
      return {
        task: "Scheduled review: look at the items that are still ideas or being planned (in DATA), pick the one that most needs developing, and develop it in depth. Name the item you chose in the summary.",
        data: {
          items: items.map((i) => ({
            id: i.id,
            title: i.title,
            category: i.category,
            product_line: i.product_line,
            status: i.status,
            idea: short(i.idea, 400),
            shoot_date: i.shoot_date,
            brief_fields: i.brief ? Object.keys(i.brief).filter((k) => (i.brief as Record<string, unknown>)[k]).sort() : [],
            has_concept: Boolean(i.concept),
            shots: i.shot_list?.length ?? 0,
          })),
        },
        nothingNote: items.length ? null : "There are no items at Idea or Planned to develop.",
      };
    }
    case "ads": {
      const [week, calendar] = await Promise.all([performanceSnapshot("7d", now), upcomingCalendar(db, today, 21)]);
      const p = week as { shopify?: { status?: string }; meta_ads?: { status?: string } };
      const none = p.shopify?.status !== "connected" && p.meta_ads?.status !== "connected";
      return {
        task: "Scheduled review: review the last 7 days of Shopify and Meta numbers (in DATA; pull 30 days too if it helps) against the $6 return goal, and propose changes for the coming weeks.",
        data: { performance_7d: week, calendar_next_3_weeks: calendar.entries },
        nothingNote: none ? "Neither Shopify nor Meta Ads numbers are available, so there is nothing to review." : null,
      };
    }
    case "content": {
      const [calendar, items] = await Promise.all([upcomingCalendar(db, today, 14), itemsInStatus(db, ["Editing", "Live", "Shooting"], 10)]);
      return {
        task: "Scheduled drafts: write captions and post copy for what is coming up in the next two weeks (in DATA). Focus on the posts and items that have no copy yet.",
        data: {
          calendar_next_2_weeks: calendar.entries,
          items: items.map((i) => ({ id: i.id, title: i.title, product_line: i.product_line, status: i.status, idea: short(i.idea, 300) })),
        },
        nothingNote: calendar.entries.length || items.length ? null : "Nothing is planned in the next two weeks and no item is in production.",
      };
    }
    case "seo": {
      const audit = await seoAuditData(db);
      return {
        task: "Scheduled review: say which findings from the latest site audit (in DATA) to fix first for search, and why.",
        data: "data" in audit ? audit.data : {},
        nothingNote: "note" in audit ? audit.note : null,
      };
    }
  }
}

/** The item as data for a run that starts from an item page or mentions one. */
export async function itemData(db: ServerSupabase, itemId: string): Promise<{ title: string; data: Record<string, unknown> } | null> {
  const { data } = await db.from("marketing_items").select("*").eq("id", itemId).maybeSingle<MarketingItem>();
  if (!data) return null;
  return { title: data.title, data: { item_id: data.id, ...itemInput(data).summary } };
}

export const NO_AUDIT_NOTE = "Run a site audit first. The SEO agent works from the latest finished audit and none has finished yet: start one on the SEO page.";

/**
 * The SEO agent's starting data: the latest finished audit as the same compact summary the "seo" suggestions scope
 * uses. A plain note instead when there is no finished audit or the SEO area isn't set up.
 */
export async function seoAuditData(db: ServerSupabase): Promise<{ data: Record<string, unknown> } | { note: string }> {
  const r = await latestAuditSummary(db);
  if (!r.ok) {
    return { note: r.missing ? "The SEO area isn't set up yet. Run migration 0006 in Supabase, then a site audit on the SEO page." : `The latest site audit couldn't be read: ${r.message}` };
  }
  if (!r.data) return { note: NO_AUDIT_NOTE };
  return { data: { seo_audit: seoInput({ ...r.data, issues: r.data.issues ?? [] }).summary } };
}

/** The report a run ends with when it cannot start (no audit yet): saved as is, no model call. */
export function earlyReport(note: string): Report {
  return {
    summary: note,
    findings: [{ title: "Nothing to review yet", detail: note, source: "SEO page (site audits)" }],
  };
}
