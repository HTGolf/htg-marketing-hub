/**
 * Human-friendly formatting for dates, money and durations.
 * Shoot dates are stored as plain calendar dates ("2026-12-13"), so they are formatted
 * from their parts and never shifted by a time zone.
 */

/** Time zone used to decide what "today" is. Override with APP_TIME_ZONE. */
export const APP_TIME_ZONE = process.env.APP_TIME_ZONE || "America/New_York";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function parts(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** "2026-12-13" -> "Dec 13, 2026". Returns "" for empty input. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const p = parts(iso);
  if (!p) return iso;
  return `${MONTHS[p.m - 1]} ${p.d}, ${p.y}`;
}

/** "2026-12-13" -> "Dec 13" (no year). */
export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const p = parts(iso);
  if (!p) return iso;
  return `${MONTHS[p.m - 1]} ${p.d}`;
}

/** "2026-11-30" -> "Monday, Nov 30". */
export function formatLongDay(iso: string): string {
  const p = parts(iso);
  if (!p) return iso;
  const weekday = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  return `${WEEKDAYS[weekday]}, ${MONTHS[p.m - 1]} ${p.d}`;
}

/** Today's calendar date in the app's time zone, as "YYYY-MM-DD". */
export function todayIso(now: Date = new Date(), timeZone: string = APP_TIME_ZONE): string {
  try {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Whole calendar days from `today` to `iso` (negative when in the past). */
export function daysBetween(today: string, iso: string): number | null {
  const a = parts(today);
  const b = parts(iso);
  if (!a || !b) return null;
  const ms = Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d);
  return Math.round(ms / 86_400_000);
}

/** 13 -> "in 13 days", 1 -> "tomorrow", 0 -> "today", -2 -> "2 days ago". */
export function relativeDays(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  if (days > 0) return `in ${days} days`;
  return `${-days} days ago`;
}

/** Convenience: relative phrase for a shoot date as seen from `today`. */
export function relativeFromToday(today: string, iso: string | null | undefined): string {
  if (!iso) return "";
  return relativeDays(daysBetween(today, iso));
}

const usdCents = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const usdWhole = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/** Money for humans: always cents for spend ("$0.42", "$1,234.50"). */
export function formatUsd(amount: number): string {
  return usdCents.format(Number.isFinite(amount) ? amount : 0);
}

/** Caps and budgets: whole dollars when there are no cents ("$200", "$150.50"). */
export function formatBudget(amount: number): string {
  const n = Number.isFinite(amount) ? amount : 0;
  return Number.isInteger(n) ? usdWhole.format(n) : usdCents.format(n);
}

/** 129 -> "2 h 9 min", 40 -> "40 min", 120 -> "2 h", 0 -> "0 min". */
export function formatMinutes(total: number): string {
  const safe = Math.max(0, Math.round(Number(total) || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

/** Timestamp for "last updated" lines: "Nov 30, 2026 at 3:04 PM". */
export function formatTimestamp(iso: string | null | undefined, timeZone: string = APP_TIME_ZONE): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const date = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(d);
  return `${date} at ${time}`;
}

/** First day of next month, for "Resets Dec 1". */
export function nextMonthStart(today: string): string {
  const p = parts(today);
  if (!p) return "";
  const y = p.m === 12 ? p.y + 1 : p.y;
  const m = p.m === 12 ? 1 : p.m + 1;
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago", then "Nov 3". */
export function timeAgo(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? "1 minute ago" : `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "1 hour ago" : `${h} hours ago`;
  const d = Math.round(h / 24);
  if (d < 7) return d === 1 ? "yesterday" : `${d} days ago`;
  return formatShortDate(new Date(t).toISOString().slice(0, 10));
}
