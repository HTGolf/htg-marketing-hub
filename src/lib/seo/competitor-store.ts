/**
 * Database side of competitor grading: the competitor list, starting a grading run, and reading results. Runs
 * are advanced by stepAudit in store.ts (the same resumable crawl as our own audit), pointed at the
 * seo_competitor_audits table. A missing table (migration 0013 not run) is reported as `missing`, never thrown.
 */
import { isMissingTableError } from "@/lib/calendar";
import type { ServerSupabase } from "@/lib/supabase/server";
import { COMPETITOR_SETUP_MESSAGE, KEEP_COMPETITOR_RUNS } from "./competitors";
import { initialState } from "./crawl";
import type { AuditProgress, FullAudit, Loaded } from "./store";
import type { Takeaways } from "./competitor-takeaways";
import type { AuditRow, AuditSummary, Issue, PageResult, SiteResult } from "./types";

const STALE_MS = 15 * 60_000;

export const failC = <T>(error: { code?: string; message?: string }): Loaded<T> => ({
  ok: false,
  missing: isMissingTableError(error),
  message: isMissingTableError(error) ? COMPETITOR_SETUP_MESSAGE : (error.message ?? "Couldn't read the competitors."),
});

export interface Competitor {
  id: string;
  name: string;
  site_url: string;
  created_at: string;
}

export interface CompetitorRunRow {
  id: string;
  competitor_id: string;
  status: AuditRow["status"];
  site_url: string;
  score: number | null;
  summary: AuditSummary | null;
  pages_done: number;
  pages_planned: number;
  phase: AuditRow["phase"];
  error: string | null;
  started_at: string;
  finished_at: string | null;
}
const RUN_COLUMNS = "id,competitor_id,status,site_url,score,summary,pages_done,pages_planned,phase,error,started_at,finished_at";

export interface CompetitorListEntry {
  competitor: Competitor;
  /** Newest finished run. */
  latest: CompetitorRunRow | null;
  /** A run in progress (or paused part way). */
  running: AuditProgress | null;
  /** The newest run failed: its message. */
  failed: string | null;
}

export interface SavedTakeaways {
  data: Takeaways;
  hash: string;
  at: string;
  by: string | null;
}

export interface CompetitorAudit extends FullAudit {
  competitor_id: string;
  takeaways: SavedTakeaways | null;
}

const toProgress = (r: Pick<CompetitorRunRow, "id" | "status" | "phase" | "pages_done" | "pages_planned" | "score" | "error">): AuditProgress => ({
  id: r.id,
  status: r.status,
  phase: r.phase,
  pagesDone: r.pages_done,
  pagesPlanned: r.pages_planned,
  score: r.score,
  error: r.error,
});

function entryFor(competitor: Competitor, runs: CompetitorRunRow[]): CompetitorListEntry {
  const mine = runs.filter((r) => r.competitor_id === competitor.id);
  const latest = mine.find((r) => r.status === "done") ?? null;
  const runningRow = mine.find((r) => r.status === "running");
  const newest = mine[0];
  return {
    competitor,
    latest,
    running: runningRow ? toProgress(runningRow) : null,
    failed: newest?.status === "failed" ? (newest.error ?? "The grading run stopped.") : null,
  };
}

/** Every competitor with its newest results. Reads only. */
export async function listCompetitors(supabase: ServerSupabase): Promise<Loaded<CompetitorListEntry[]>> {
  const { data: comps, error } = await supabase.from("seo_competitors").select("id,name,site_url,created_at").order("created_at", { ascending: true });
  if (error) return failC(error);
  if (!comps?.length) return { ok: true, data: [] };
  const { data: runs, error: e2 } = await supabase
    .from("seo_competitor_audits")
    .select(RUN_COLUMNS)
    .order("started_at", { ascending: false })
    .limit(200);
  if (e2) return failC(e2);
  return { ok: true, data: (comps as Competitor[]).map((c) => entryFor(c, (runs ?? []) as CompetitorRunRow[])) };
}

export async function loadCompetitor(supabase: ServerSupabase, id: string): Promise<Loaded<Competitor | null>> {
  const { data, error } = await supabase.from("seo_competitors").select("id,name,site_url,created_at").eq("id", id).maybeSingle();
  if (error) return failC(error);
  return { ok: true, data: (data as Competitor | null) ?? null };
}

/** One competitor's page: the newest finished run in full (with saved takeaways) and any run in progress. */
export async function loadCompetitorDetail(
  supabase: ServerSupabase,
  id: string,
): Promise<Loaded<{ entry: CompetitorListEntry; audit: CompetitorAudit | null } | null>> {
  const comp = await loadCompetitor(supabase, id);
  if (!comp.ok) return comp;
  if (!comp.data) return { ok: true, data: null };
  const { data: runs, error } = await supabase
    .from("seo_competitor_audits")
    .select(RUN_COLUMNS)
    .eq("competitor_id", id)
    .order("started_at", { ascending: false })
    .limit(KEEP_COMPETITOR_RUNS + 5);
  if (error) return failC(error);
  const entry = entryFor(comp.data, (runs ?? []) as CompetitorRunRow[]);
  let audit: CompetitorAudit | null = null;
  if (entry.latest) {
    const { data, error: e2 } = await supabase
      .from("seo_competitor_audits")
      .select(`${RUN_COLUMNS},issues,pages,site,takeaways,takeaways_hash,takeaways_at,takeaways_by_name`)
      .eq("id", entry.latest.id)
      .maybeSingle();
    if (e2) return failC(e2);
    if (data) {
      const d = data as CompetitorRunRow & {
        issues: Issue[] | null;
        pages: PageResult[] | null;
        site: SiteResult;
        takeaways: Takeaways | null;
        takeaways_hash: string | null;
        takeaways_at: string | null;
        takeaways_by_name: string | null;
      };
      audit = {
        id: d.id,
        competitor_id: d.competitor_id,
        status: d.status,
        site_url: d.site_url,
        score: d.score,
        summary: d.summary,
        pages_done: d.pages_done,
        error: d.error,
        started_at: d.started_at,
        finished_at: d.finished_at,
        issues: d.issues ?? [],
        pages: d.pages ?? [],
        site: d.site,
        takeaways: d.takeaways && d.takeaways_hash && d.takeaways_at ? { data: d.takeaways, hash: d.takeaways_hash, at: d.takeaways_at, by: d.takeaways_by_name } : null,
      };
    }
  }
  return { ok: true, data: { entry, audit } };
}

/** Starts a grading run for one competitor, or returns the one already in progress (a double click starts one). */
export async function startCompetitorAudit(supabase: ServerSupabase, competitor: Competitor, maxPages: number): Promise<Loaded<AuditProgress>> {
  const { data: running, error } = await supabase
    .from("seo_competitor_audits")
    .select("id,status,phase,pages_done,pages_planned,score,error,updated_at")
    .eq("competitor_id", competitor.id)
    .eq("status", "running")
    .order("started_at", { ascending: false });
  if (error) return failC(error);
  for (const r of running ?? []) {
    if (Date.now() - Date.parse(String(r.updated_at)) < STALE_MS) return { ok: true, data: toProgress(r as Parameters<typeof toProgress>[0]) };
    await supabase
      .from("seo_competitor_audits")
      .update({ status: "failed", error: "Stopped before it finished (the page was closed).", state: null, lease_until: null })
      .eq("id", r.id);
  }
  const { data, error: insErr } = await supabase
    .from("seo_competitor_audits")
    .insert({ competitor_id: competitor.id, status: "running", site_url: competitor.site_url, phase: "site", state: initialState(), pages_planned: maxPages })
    .select("id,status,phase,pages_done,pages_planned,score,error")
    .single();
  if (insErr || !data) return failC(insErr ?? { message: "Couldn't start grading." });
  return { ok: true, data: toProgress(data as CompetitorRunRow) };
}

/** The address a run crawls (fixed when it started), for the step route. */
export async function loadRunTarget(supabase: ServerSupabase, auditId: string): Promise<Loaded<{ site_url: string; competitor_id: string } | null>> {
  const { data, error } = await supabase.from("seo_competitor_audits").select("site_url,competitor_id").eq("id", auditId).maybeSingle();
  if (error) return failC(error);
  return { ok: true, data: (data as { site_url: string; competitor_id: string } | null) ?? null };
}

/** Deletes a competitor's runs beyond the newest KEEP_COMPETITOR_RUNS (finished or failed ones only). */
export function pruneCompetitorRuns(competitorId: string) {
  return async (supabase: ServerSupabase) => {
    const { data } = await supabase
      .from("seo_competitor_audits")
      .select("id,status")
      .eq("competitor_id", competitorId)
      .order("started_at", { ascending: false })
      .range(KEEP_COMPETITOR_RUNS, KEEP_COMPETITOR_RUNS + 50);
    const ids = (data ?? []).filter((r) => r.status !== "running").map((r) => r.id as string);
    if (ids.length) await supabase.from("seo_competitor_audits").delete().in("id", ids);
  };
}

export async function saveTakeaways(
  supabase: ServerSupabase,
  auditId: string,
  row: { takeaways: Takeaways; hash: string; usageId: string | null; by: string | null },
): Promise<string> {
  const at = new Date().toISOString();
  const { error } = await supabase
    .from("seo_competitor_audits")
    .update({ takeaways: row.takeaways, takeaways_hash: row.hash, takeaways_usage_id: row.usageId, takeaways_at: at, takeaways_by_name: row.by })
    .eq("id", auditId);
  if (error) console.error("[seo] couldn't save competitor takeaways", error.message);
  return at;
}

export type OwnAudit = FullAudit;

/** Our store's newest finished audit (for the comparison), or null when there is none yet. */
export async function loadLatestOwnAudit(supabase: ServerSupabase): Promise<OwnAudit | null> {
  const { data, error } = await supabase
    .from("seo_audits")
    .select("id,status,site_url,score,summary,pages_done,error,started_at,finished_at,issues,pages,site")
    .eq("status", "done")
    .order("started_at", { ascending: false })
    .limit(1);
  if (error || !data?.[0]) return null;
  const d = data[0] as FullAudit;
  return { ...d, issues: (d.issues ?? []) as Issue[], pages: (d.pages ?? []) as PageResult[] };
}
