/**
 * Scheduling times in the team's time zone (America/Los_Angeles, the same zone the agents' schedules use). The
 * calendar works on plain dates; a post is placed on the date its scheduled instant falls on in that zone. Pure
 * (Intl only), so it is unit tested across daylight saving.
 */
import { TEAM_TIME_ZONE, teamDate } from "@/lib/agents/schedule";

export { TEAM_TIME_ZONE, teamDate };

/** The Instagram cron in vercel.json, in UTC: 16:00 UTC is 8 am in Los Angeles in winter, 9 am in summer. */
export const INSTAGRAM_CRON_SCHEDULE = "0 16 * * *";
export const INSTAGRAM_CRON_HOUR_UTC = 16;
/** Vercel Hobby runs a daily cron at some point within its hour. */
export const CRON_WINDOW_MINUTES = 60;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function partsIn(ms: number, timeZone: string) {
  const out: Record<string, number> = {};
  for (const p of new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(ms)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Offset of `timeZone` from UTC at an instant, in ms (Los Angeles: -8 h or -7 h). */
export function zoneOffsetMs(ms: number, timeZone = TEAM_TIME_ZONE): number {
  const p = partsIn(ms, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * A wall-clock date and time in the team's zone ("2026-12-02", "09:30") as a UTC instant, or null when either is
 * malformed or the time does not exist (the hour skipped when clocks go forward). An hour that happens twice
 * (clocks go back) resolves to the first one.
 */
export function zonedToUtc(date: string, time: string, timeZone = TEAM_TIME_ZONE): Date | null {
  const d = DATE_RE.exec(date ?? "");
  const t = TIME_RE.exec(time ?? "");
  if (!d || !t) return null;
  const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const [hh, mm] = [Number(t[1]), Number(t[2])];
  const wall = Date.UTC(y, m - 1, day, hh, mm);
  const check = new Date(Date.UTC(y, m - 1, day));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== day) return null;
  // Try the offsets around the wall time; keep the earliest that maps back to the same wall clock.
  const candidates = [zoneOffsetMs(wall - 12 * 3600_000, timeZone), zoneOffsetMs(wall + 12 * 3600_000, timeZone)]
    .map((off) => wall - off)
    .sort((a, b) => a - b);
  for (const ms of candidates) {
    const back = utcToZoned(new Date(ms), timeZone);
    if (back.date === date && back.time === time) return new Date(ms);
  }
  return null;
}

/** An instant as the team's wall clock: { date: "2026-12-02", time: "09:30" }. */
export function utcToZoned(at: Date | string | number, timeZone = TEAM_TIME_ZONE): { date: string; time: string } {
  const ms = new Date(at).getTime();
  const p = partsIn(ms, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
}

/** "Tue, Dec 2, 9:30 AM PST" in the team's zone. */
export function formatTeamDateTime(at: Date | string | number, timeZone = TEAM_TIME_ZONE): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(d);
}

/** "9:00 AM PST" in the team's zone. */
export function formatTeamTime(at: Date | string | number, timeZone = TEAM_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(at));
}

/** The first daily cron tick (hourUtc:00 UTC) at or after `at`. */
export function nextDailyCheck(at: Date | number, hourUtc = INSTAGRAM_CRON_HOUR_UTC): Date {
  const ms = new Date(at).getTime();
  const d = new Date(ms);
  let tick = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hourUtc);
  if (tick < ms) tick += 86_400_000;
  return new Date(tick);
}

/**
 * Optional INSTAGRAM_CHECK_EVERY_MINUTES: set it when an outside scheduler calls the cron route that often, so the
 * page can promise "within N minutes" instead of the next daily check. Null when unset or invalid.
 */
export function checkEveryMinutes(env: Record<string, string | undefined> = process.env): number | null {
  const n = Number.parseInt(env.INSTAGRAM_CHECK_EVERY_MINUTES?.trim() ?? "", 10);
  return Number.isFinite(n) && n >= 1 && n <= 720 ? n : null;
}

/**
 * When a post scheduled for `scheduledAt` actually goes out, as a sentence for the schedule picker.
 * With a frequent trigger: within N minutes. Otherwise: at the next daily check after that time.
 */
export function goesOutNote(scheduledAt: Date, everyMinutes: number | null, now: Date = new Date()): string {
  const from = scheduledAt.getTime() < now.getTime() ? now : scheduledAt;
  if (everyMinutes) return `Goes out within ${withinPhrase(everyMinutes)} of ${formatTeamDateTime(from)}.`;
  const tick = nextDailyCheck(from);
  const end = new Date(tick.getTime() + CRON_WINDOW_MINUTES * 60_000);
  return `Goes out at the next daily check after that: ${formatTeamDateTime(tick)} (it can run up to ${formatTeamTime(end).replace(/ [A-Z]+$/, "")}).`;
}

/** "about a minute" / "about 5 minutes". */
export function withinPhrase(minutes: number): string {
  return minutes <= 1 ? "about a minute" : `about ${minutes} minutes`;
}
