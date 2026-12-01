/**
 * When a scheduled agent is due. Pure (Intl only), so it is unit tested, including across daylight saving.
 *
 * There is one daily cron tick (see vercel.json). A schedule names days in the team's time zone; on each tick the
 * cron route runs every agent whose most recent scheduled day has not been covered yet. Missed ticks catch up on
 * the next one, a duplicate tick on the same day finds nothing due, and a schedule set today never back-fills a
 * day before it was set.
 */

export const TEAM_TIME_ZONE = "America/Los_Angeles";

export type Schedule = { kind: "off" } | { kind: "daily" } | { kind: "weekly"; weekday: number };

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** The daily cron in vercel.json, in UTC: 14:00 UTC is 6 am in Los Angeles in winter, 7 am in summer. */
export const CRON_SCHEDULE = "0 14 * * *";
export const CRON_HOUR_UTC = 14;

/** The calendar date ("YYYY-MM-DD") of an instant in the team's time zone. */
export function teamDate(at: Date | number, timeZone = TEAM_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** 0 = Sunday for a "YYYY-MM-DD" date (a plain calendar date, so no time zone is involved). */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The latest scheduled day on or before `today`, or null when the schedule is off. */
export function latestSlot(schedule: Schedule, today: string): string | null {
  if (schedule.kind === "off") return null;
  if (schedule.kind === "daily") return today;
  const back = (weekdayOf(today) - schedule.weekday + 7) % 7;
  return addDays(today, -back);
}

/** The first scheduled day strictly after `date`. */
export function slotAfter(schedule: Schedule, date: string): string | null {
  if (schedule.kind === "off") return null;
  if (schedule.kind === "daily") return addDays(date, 1);
  const ahead = (schedule.weekday - weekdayOf(date) + 7) % 7 || 7;
  return addDays(date, ahead);
}

export interface DueInput {
  schedule: Schedule;
  enabled: boolean;
  /** When the schedule was last set. Days before it are never run. */
  scheduleSetAt: string | Date | null;
  /** created_at of the last scheduled run (any outcome, skipped included). */
  lastScheduledAt: string | Date | null;
  now: Date;
}

/** True when the cron should run (or skip-check) this agent now. */
export function isDue({ schedule, enabled, scheduleSetAt, lastScheduledAt, now }: DueInput): boolean {
  if (!enabled) return false;
  const slot = latestSlot(schedule, teamDate(now));
  if (!slot) return false;
  if (scheduleSetAt && slot < teamDate(new Date(scheduleSetAt))) return false;
  if (lastScheduledAt && teamDate(new Date(lastScheduledAt)) >= slot) return false;
  return true;
}

/**
 * The next day the cron will run this agent ("YYYY-MM-DD", team time), or null when it is off or disabled.
 * When it is due now but the tick for today has passed, that is the next tick.
 */
export function nextRunDate(input: Omit<DueInput, "now"> & { now: Date }): string | null {
  const { schedule, enabled, now } = input;
  if (!enabled || schedule.kind === "off") return null;
  const today = teamDate(now);
  const tickToday = Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)), CRON_HOUR_UTC);
  // Today's tick has happened (or is happening) once now is past its hour; LA dates and the 14:00 UTC tick share a day.
  const tickPassed = now.getTime() >= tickToday + 60 * 60_000;
  if (isDue(input)) return tickPassed ? addDays(today, 1) : today;
  // Not due: today's slot (if any) is covered or came before the schedule was set, so the next one is later.
  return slotAfter(schedule, today);
}

/** "Every day", "Mondays", "Off". */
export function describeSchedule(schedule: Schedule): string {
  if (schedule.kind === "off") return "Off";
  if (schedule.kind === "daily") return "Every day";
  return `${WEEKDAY_NAMES[schedule.weekday]}s`;
}

/** Settings row columns -> Schedule. Anything unexpected reads as off. */
export function scheduleFromRow(row: { schedule?: string | null; weekday?: number | null } | null | undefined): Schedule | null {
  if (!row?.schedule) return null;
  if (row.schedule === "daily") return { kind: "daily" };
  if (row.schedule === "weekly" && typeof row.weekday === "number" && row.weekday >= 0 && row.weekday <= 6) {
    return { kind: "weekly", weekday: row.weekday };
  }
  return { kind: "off" };
}
