/**
 * Database side of the site audit: start a run, advance it one step at a time (with an optimistic lock so two
 * tabs never run the same step), finish it, and read results for the page. A missing table (migration 0006 not
 * run) is reported as `missing`, never thrown.
 */
import { isMissingTableError } from "@/lib/calendar";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { SeoConfig } from "./config";
import { finalizeAudit, initialState, progressOf, runStep, type StepDeps } from "./crawl";
import { STOP_MESSAGES } from "./storefront-messages";
import type { AuditPhase, AuditRow, AuditSummary, CrawlState, Issue, PageResult, SiteResult } from "./types";

export const SEO_SETUP_MESSAGE = "The SEO area isn't set up yet. Run migration 0006 in Supabase.";
export const KEEP_RUNS = 20;
/** A step holds the run for this long; a crashed step frees it after this. */
const LEASE_MS = 75_000;
/** A running audit nobody has advanced for this long is treated as abandoned. */
const STALE_MS = 15 * 60_000;

type Cfg = Extract<SeoConfig, { ok: true }>;
export type Loaded<T> = { ok: true; data: T } | { ok: false; missing: boolean; message: string };

const fail = <T>(error: { code?: string; message?: string }): Loaded<T> => ({
  ok: false,
  missing: isMissingTableError(error),
  message: isMissingTableError(error) ? SEO_SETUP_MESSAGE : (error.message ?? "Couldn't read the audit."),
});

export interface AuditListRow {
  id: string;
  status: AuditRow["status"];
  site_url: string;
  score: number | null;
  summary: AuditSummary | null;
  pages_done: number;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}
const LIST_COLUMNS = "id,status,site_url,score,summary,pages_done,error,started_at,finished_at";

export interface AuditProgress {
  id: string;
  status: AuditRow["status"];
  phase: AuditPhase | null;
  pagesDone: number;
  pagesPlanned: number;
  score: number | null;
  error: string | null;
}

export interface FullAudit extends AuditListRow {
  issues: Issue[];
  pages: PageResult[];
  site: SiteResult;
}

export interface AuditOverview {
  history: AuditListRow[];
  latest: FullAudit | null;
  previous: { id: string; issues: Issue[]; started_at: string; score: number | null } | null;
  running: AuditProgress | null;
}

function toProgress(r: Pick<AuditRow, "id" | "status" | "phase" | "pages_done" | "pages_planned" | "score" | "error">): AuditProgress {
  return { id: r.id, status: r.status, phase: r.phase, pagesDone: r.pages_done, pagesPlanned: r.pages_planned, score: r.score, error: r.error };
}

/** Everything the SEO page shows. Reads only; nothing is fetched from the site. */
export async function loadAuditOverview(supabase: ServerSupabase): Promise<Loaded<AuditOverview>> {
  const { data: history, error } = await supabase.from("seo_audits").select(LIST_COLUMNS).order("started_at", { ascending: false }).limit(KEEP_RUNS);
  if (error) return fail(error);
  const rows = (history ?? []) as AuditListRow[];
  const done = rows.filter((r) => r.status === "done");
  const runningRow = rows.find((r) => r.status === "running") ?? null;
  let latest: FullAudit | null = null;
  let previous: AuditOverview["previous"] = null;
  if (done[0]) {
    const { data, error: e2 } = await supabase.from("seo_audits").select(`${LIST_COLUMNS},issues,pages,site`).eq("id", done[0].id).maybeSingle();
    if (e2) return fail(e2);
    if (data) latest = { ...(data as FullAudit), issues: (data.issues ?? []) as Issue[], pages: (data.pages ?? []) as PageResult[] };
  }
  if (done[1]) {
    const { data } = await supabase.from("seo_audits").select("id,issues,started_at,score").eq("id", done[1].id).maybeSingle();
    if (data) previous = { id: data.id as string, issues: (data.issues ?? []) as Issue[], started_at: data.started_at as string, score: data.score as number | null };
  }
  let running: AuditProgress | null = null;
  if (runningRow) {
    const { data } = await supabase.from("seo_audits").select("id,status,phase,pages_done,pages_planned,score,error").eq("id", runningRow.id).maybeSingle();
    if (data) running = toProgress(data as AuditRow);
  }
  return { ok: true, data: { history: rows, latest, previous, running } };
}

/** Starts a run, or returns the one already in progress (so a double click never starts two). */
export async function startAudit(supabase: ServerSupabase, cfg: Cfg): Promise<Loaded<AuditProgress>> {
  const { data: running, error } = await supabase
    .from("seo_audits")
    .select("id,status,phase,pages_done,pages_planned,score,error,updated_at")
    .eq("status", "running")
    .order("started_at", { ascending: false });
  if (error) return fail(error);
  for (const r of running ?? []) {
    if (Date.now() - Date.parse(String(r.updated_at)) < STALE_MS) return { ok: true, data: toProgress(r as AuditRow) };
    await supabase
      .from("seo_audits")
      .update({ status: "failed", error: "Stopped before it finished (the page was closed).", state: null, lease_until: null })
      .eq("id", r.id);
  }
  const { data, error: insErr } = await supabase
    .from("seo_audits")
    .insert({ status: "running", site_url: cfg.siteUrl, phase: "site", state: initialState(), pages_planned: cfg.maxPages })
    .select("id,status,phase,pages_done,pages_planned,score,error")
    .single();
  if (insErr || !data) return fail(insErr ?? { message: "Couldn't start the audit." });
  return { ok: true, data: toProgress(data as AuditRow) };
}

/** Deletes runs beyond the newest KEEP_RUNS (finished or failed ones only). */
async function prune(supabase: ServerSupabase) {
  const { data } = await supabase.from("seo_audits").select("id,status").order("started_at", { ascending: false }).range(KEEP_RUNS, KEEP_RUNS + 200);
  const ids = (data ?? []).filter((r) => r.status !== "running").map((r) => r.id as string);
  if (ids.length) await supabase.from("seo_audits").delete().in("id", ids);
}

export type StepResult = Loaded<AuditProgress & { busy?: boolean }>;

/** Which table a run lives in: our own store's audits, or competitor grading runs (same columns). */
export type AuditTable = "seo_audits" | "seo_competitor_audits";
export interface StepOptions {
  table?: AuditTable;
  /** Runs after a run finishes (keeps the table small). Defaults to the seo_audits pruning. */
  prune?: (supabase: ServerSupabase) => Promise<void>;
}

/**
 * Advances a run by one time-boxed step. If another request holds the run (a second tab), returns its progress
 * without doing any work.
 */
export async function stepAudit(
  supabase: ServerSupabase,
  id: string,
  cfg: Cfg,
  deps: StepDeps = {},
  opts: StepOptions = {},
): Promise<StepResult | { ok: false; missing: false; message: string; notFound: true }> {
  const table = opts.table ?? "seo_audits";
  const { data: row, error } = await supabase
    .from(table)
    .select("id,status,site_url,phase,pages_done,pages_planned,score,error,state,version,lease_until")
    .eq("id", id)
    .maybeSingle();
  if (error) return fail(error);
  if (!row) return { ok: false, missing: false, message: "That audit no longer exists.", notFound: true };
  const r = row as AuditRow;
  if (r.status !== "running") return { ok: true, data: toProgress(r) };
  if (r.lease_until && Date.parse(r.lease_until) > Date.now()) return { ok: true, data: { ...toProgress(r), busy: true } };

  const claimedVersion = r.version + 1;
  const { data: claimed, error: claimErr } = await supabase
    .from(table)
    .update({ version: claimedVersion, lease_until: new Date(Date.now() + LEASE_MS).toISOString() })
    .eq("id", id)
    .eq("version", r.version)
    .select("id");
  if (claimErr) return fail(claimErr);
  if (!claimed?.length) return { ok: true, data: { ...toProgress(r), busy: true } };

  const save = async (patch: Record<string, unknown>) => {
    const { data, error: saveErr } = await supabase
      .from(table)
      .update({ ...patch, version: claimedVersion + 1, lease_until: null })
      .eq("id", id)
      .eq("version", claimedVersion)
      .select("id,status,phase,pages_done,pages_planned,score,error")
      .maybeSingle();
    if (saveErr) return fail<AuditProgress>(saveErr);
    return { ok: true as const, data: toProgress((data ?? { ...r, ...patch }) as AuditRow) };
  };

  if (r.site_url !== cfg.siteUrl) {
    return save({ status: "failed", state: null, error: "The site address (SEO_SITE_URL) changed during the audit. Run it again." });
  }

  let state: CrawlState = r.state ?? initialState();
  try {
    state = await runStep(state, cfg, { budgetMs: cfg.stepMs, ...deps });
  } catch (e) {
    console.error("[seo] audit step failed", e instanceof Error ? e.name : typeof e);
    return save({ status: "failed", state: null, error: "The audit stopped because of an unexpected error. Run it again." });
  }
  if (state.stop) {
    // Password missing or not accepted: stop with a plain message instead of auditing the password page.
    return save({ status: "failed", state: null, error: STOP_MESSAGES[state.stop] });
  }
  const progress = progressOf(state, cfg);

  if (state.phase === "finalize") {
    const result = finalizeAudit(state);
    const saved = await save({
      status: "done",
      phase: "finalize",
      state: null,
      pages_done: result.pages.length,
      pages_planned: result.pages.length,
      score: result.summary.score,
      summary: result.summary,
      issues: result.issues,
      pages: result.pages,
      site: result.site,
      finished_at: new Date().toISOString(),
    });
    await (opts.prune ?? prune)(supabase).catch(() => {});
    return saved;
  }
  return save({ state, phase: state.phase, pages_done: progress.done, pages_planned: progress.planned });
}

/** Issues of one finished run, for the CSV export. */
export async function loadAuditIssues(supabase: ServerSupabase, id: string): Promise<Loaded<{ issues: Issue[]; started_at: string }>> {
  const { data, error } = await supabase.from("seo_audits").select("id,status,issues,started_at").eq("id", id).maybeSingle();
  if (error) return fail(error);
  if (!data || data.status !== "done") return { ok: false, missing: false, message: "That audit isn't finished." };
  return { ok: true, data: { issues: (data.issues ?? []) as Issue[], started_at: data.started_at as string } };
}

/** The newest finished run: score, category scores, the top issues and AI readiness. For the assistant. */
export async function latestAuditSummary(supabase: ServerSupabase) {
  const { data, error } = await supabase
    .from("seo_audits")
    .select("id,status,site_url,score,summary,issues,site,started_at,finished_at")
    .eq("status", "done")
    .order("started_at", { ascending: false })
    .limit(1);
  if (error) return fail<null>(error);
  const row = data?.[0];
  if (!row) return { ok: true as const, data: null };
  return { ok: true as const, data: row as AuditListRow & { issues: Issue[]; site: SiteResult } };
}
