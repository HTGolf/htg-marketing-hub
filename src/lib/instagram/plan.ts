/**
 * The Instagram planner's pure rules: where each post sits on the Plan calendar, moving a post to another day while
 * keeping its time of day, and the checks a planned or scheduled time must pass. Team time zone (Los Angeles).
 */
import { addDays } from "@/lib/calendar";
import { teamDate, utcToZoned, zonedToUtc } from "./time";
import type { PostStatus, PostView } from "./types";

/** New posts started from a day on the planner are planned for this time. */
export const PLAN_DEFAULT_TIME = "09:00";
/** Scheduling is refused further ahead than this (matches the schedule route). */
export const MAX_AHEAD_DAYS = 366;

export type PlanKind = "planned" | "scheduled" | "publishing" | "published" | "failed";

export interface PlanEntry {
  postId: string;
  kind: PlanKind;
  /** The instant it is planned, scheduled or was published. */
  at: string;
  /** Its day and time in the team's zone. */
  date: string;
  time: string;
}

const KIND: Record<PostStatus, PlanKind> = { draft: "planned", scheduled: "scheduled", publishing: "publishing", published: "published", failed: "failed" };

/** Where a post sits on the planner, or null when it has no day yet (an unplanned draft). */
export function planEntry(post: Pick<PostView, "id" | "status" | "scheduledAt" | "plannedAt" | "publishedAt">): PlanEntry | null {
  const at =
    post.status === "published"
      ? (post.publishedAt ?? post.scheduledAt)
      : post.status === "scheduled" || post.status === "publishing"
        ? post.scheduledAt
        : post.plannedAt;
  if (!at || Number.isNaN(Date.parse(at))) return null;
  const { date, time } = utcToZoned(at);
  return { postId: post.id, kind: KIND[post.status], at, date, time };
}

/** Entries grouped by day, each day sorted by time. */
export function entriesByDay(posts: Parameters<typeof planEntry>[0][]): Map<string, PlanEntry[]> {
  const out = new Map<string, PlanEntry[]>();
  for (const p of posts) {
    const e = planEntry(p);
    if (!e) continue;
    out.set(e.date, [...(out.get(e.date) ?? []), e]);
  }
  for (const list of out.values()) list.sort((a, b) => a.at.localeCompare(b.at));
  return out;
}

/** The same time of day on another date, or null when that wall time doesn't exist there (spring forward). */
export function moveKeepingTime(at: string, date: string): Date | null {
  return zonedToUtc(date, utcToZoned(at).time);
}

export type SlotCheck = { ok: true; at: Date } | { ok: false; error: string };

/**
 * Checks a planned or scheduled time. Scheduled posts must be at least a minute ahead and within a year; a draft's
 * plan only has to be today or later (a plan in the past is a plan nobody will keep).
 */
export function checkSlot(date: string, time: string, kind: "plan" | "schedule", now: Date = new Date()): SlotCheck {
  const at = zonedToUtc(date, time);
  if (!at) return { ok: false, error: "That date and time don't exist in Los Angeles time." };
  if (at.getTime() > now.getTime() + MAX_AHEAD_DAYS * 86_400_000) return { ok: false, error: "Choose a time within the next year." };
  if (kind === "schedule" && at.getTime() < now.getTime() + 60_000) return { ok: false, error: "Choose a time in the future." };
  if (kind === "plan" && date < teamDate(now)) return { ok: false, error: "Choose today or a later day." };
  return { ok: true, at };
}

/** Weeks (Sunday first) from today through `weeks` weeks that have nothing planned, scheduled or published. */
export function emptyWeeks(byDay: Map<string, PlanEntry[]>, today: string, weeks = 6): string[] {
  const out: string[] = [];
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const start = addDays(today, -dow);
  for (let w = 0; w < weeks; w++) {
    const first = addDays(start, w * 7);
    let any = false;
    for (let d = 0; d < 7 && !any; d++) {
      const day = addDays(first, d);
      if (day >= today && (byDay.get(day)?.length ?? 0) > 0) any = true;
      if (day < today && w === 0 && (byDay.get(day)?.length ?? 0) > 0) any = true;
    }
    if (!any) out.push(first);
  }
  return out;
}
