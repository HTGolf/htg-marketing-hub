/**
 * On-time publishing (migration 0014): a Supabase pg_cron job calls /api/cron/instagram every minute, and every call
 * of the publisher writes a heartbeat to instagram_scheduler. The pages read the heartbeat to say honestly how soon a
 * scheduled post goes out. Everything here is forgiving: before migration 0014 there is no table, and the posts must
 * keep working on the daily cron.
 */
import { scheduledRunsStatus } from "@/lib/agents/config";
import type { ServerSupabase } from "@/lib/supabase/server";
import { checkEveryMinutes } from "./time";
import type { CronSummary } from "./service";

export { withinPhrase } from "./time";

export const SCHEDULER_SETUP_MESSAGE = "On-time publishing needs migration 0014 (instagram planner) in Supabase.";
/** A heartbeat older than this, with the job on, means the job isn't reaching the hub. */
export const STALE_AFTER_MINUTES = 15;

export interface SchedulerState {
  /** Migration 0014 has run (the table answers). */
  migrated: boolean;
  enabled: boolean;
  everyMinutes: number | null;
  enabledByName: string | null;
  enabledAt: string | null;
  lastCheckAt: string | null;
}

export const NO_SCHEDULER: SchedulerState = { migrated: false, enabled: false, everyMinutes: null, enabledByName: null, enabledAt: null, lastCheckAt: null };

interface Row {
  enabled: boolean;
  every_minutes: number | null;
  enabled_by_name: string | null;
  enabled_at: string | null;
  last_check_at: string | null;
}

export async function readScheduler(db: ServerSupabase): Promise<SchedulerState> {
  try {
    const { data, error } = await db.from("instagram_scheduler").select("enabled,every_minutes,enabled_by_name,enabled_at,last_check_at").eq("id", 1).maybeSingle<Row>();
    if (error) return NO_SCHEDULER;
    if (!data) return { ...NO_SCHEDULER, migrated: true };
    return {
      migrated: true,
      enabled: Boolean(data.enabled),
      everyMinutes: data.every_minutes ?? null,
      enabledByName: data.enabled_by_name,
      enabledAt: data.enabled_at,
      lastCheckAt: data.last_check_at,
    };
  } catch {
    return NO_SCHEDULER;
  }
}

/** The publisher's heartbeat (service role). Never throws: a missing table must not stop a publish. */
export async function recordCheck(db: ServerSupabase, summary: Partial<CronSummary>, at: Date = new Date()): Promise<void> {
  try {
    await db
      .from("instagram_scheduler")
      .upsert({ id: 1, last_check_at: at.toISOString(), last_result: summary, updated_at: at.toISOString() }, { onConflict: "id" });
  } catch {
    // Before migration 0014.
  }
}

export interface Cadence {
  /** Posts go out within about this many minutes of their time; null means the next daily check. */
  everyMinutes: number | null;
  /** On-time publishing is on but hasn't checked in for a while. */
  stale: boolean;
  /** Where the promise comes from, for the status line. */
  source: "supabase" | "env" | "daily";
}

/**
 * How precise scheduling is right now. The pg_cron job counts only while it keeps checking in; otherwise the optional
 * INSTAGRAM_CHECK_EVERY_MINUTES (an outside scheduler) or the daily Vercel cron.
 */
export function cadence(state: SchedulerState, envEvery: number | null, now: Date = new Date()): Cadence {
  if (state.enabled && state.everyMinutes) {
    const last = state.lastCheckAt ? Date.parse(state.lastCheckAt) : NaN;
    const limit = Math.max(STALE_AFTER_MINUTES, state.everyMinutes * 3) * 60_000;
    const since = state.enabledAt ? Date.parse(state.enabledAt) : NaN;
    // Just turned on: give the first call a few minutes before calling it stale.
    const fresh = (Number.isFinite(last) && now.getTime() - last <= limit) || (Number.isFinite(since) && now.getTime() - since <= limit);
    if (fresh) return { everyMinutes: state.everyMinutes, stale: false, source: "supabase" };
    return { everyMinutes: envEvery, stale: true, source: envEvery ? "env" : "daily" };
  }
  return { everyMinutes: envEvery, stale: false, source: envEvery ? "env" : "daily" };
}

/**
 * The hub's public address for the job to call: Vercel's production domain when it is exposed
 * (VERCEL_PROJECT_PRODUCTION_URL), otherwise the address the page was opened on, if it is https.
 */
export function hubUrl(env: Record<string, string | undefined>, requestOrigin: string | null): string | null {
  const prod = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prod && /^[A-Za-z0-9.-]+$/.test(prod)) return `https://${prod}`;
  if (requestOrigin) {
    try {
      const u = new URL(requestOrigin);
      if (u.protocol === "https:" && !/^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname)) return u.origin;
    } catch {
      return null;
    }
  }
  return null;
}


export interface SchedulingView {
  ready: boolean;
  missing: string[];
  everyMinutes: number | null;
  stale: boolean;
  source: Cadence["source"];
  state: SchedulerState;
}

/** Everything the pages say about scheduling: whether it can run at all, and how precisely. */
export async function schedulingView(db: ServerSupabase, now: Date = new Date()): Promise<SchedulingView> {
  const runs = scheduledRunsStatus();
  const state = await readScheduler(db);
  const c = cadence(state, checkEveryMinutes(), now);
  return { ready: runs.ready, missing: runs.missing, everyMinutes: c.everyMinutes, stale: c.stale, source: c.source, state };
}
