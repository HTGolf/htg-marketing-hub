/**
 * Everything the fix list, its printable page and its spreadsheet show, from the database only: the latest
 * finished audit as rows, the ticks with their status against that audit, saved drafts and the changes made from
 * the hub. Nothing here calls Shopify or the AI.
 */
import type { ServerSupabase } from "@/lib/supabase/server";
import { buildFixList, cappedCodes, tickStates, type FixRow, type TickState } from "./fix-list";
import { listDrafts, loadTicks, recentChanges } from "./fix-store";
import { changeView, type ChangeView } from "./fix-service";
import type { FullAudit } from "./store";

export interface FixListData {
  rows: FixRow[];
  ticks: TickState[];
  /** False when migration 0010 hasn't run (ticks, Fix and drafts say so; the list and downloads still work). */
  ready: boolean;
  drafts: string[];
  changes: ChangeView[];
}

export const draftKey = (pageUrl: string, field: string) => `${pageUrl}|${field}`;

export async function loadFixListData(supabase: ServerSupabase, audit: FullAudit): Promise<FixListData> {
  const origin = audit.site.origin;
  const rows = buildFixList(audit.issues, origin);
  const [ticks, drafts, changes] = await Promise.all([loadTicks(supabase, origin), listDrafts(supabase), recentChanges(supabase, origin)]);
  const ready = !((!ticks.ok && ticks.missing) || (!drafts.ok && drafts.missing) || (!changes.ok && changes.missing));
  return {
    rows,
    ticks: ticks.ok ? tickStates(ticks.data, rows, audit.started_at, cappedCodes(audit.issues)) : [],
    ready,
    drafts: drafts.ok ? drafts.data.map((d) => draftKey(d.page_url, d.field)) : [],
    changes: changes.ok ? changes.data.map(changeView) : [],
  };
}

/** The newest finished audit with its issues, for the printable page and the spreadsheet. */
export async function loadLatestFullAudit(supabase: ServerSupabase): Promise<{ ok: true; audit: FullAudit | null } | { ok: false; missing: boolean; message: string }> {
  const { data, error } = await supabase
    .from("seo_audits")
    .select("id,status,site_url,score,summary,pages_done,error,started_at,finished_at,issues,site")
    .eq("status", "done")
    .order("started_at", { ascending: false })
    .limit(1);
  if (error) {
    const missing = error.code === "PGRST205" || error.code === "42P01";
    return { ok: false, missing, message: missing ? "The SEO area isn't set up yet. Run migration 0006 in Supabase." : "Couldn't read the audit." };
  }
  const row = data?.[0];
  if (!row) return { ok: true, audit: null };
  return { ok: true, audit: { ...(row as FullAudit), issues: row.issues ?? [], pages: [] } };
}
