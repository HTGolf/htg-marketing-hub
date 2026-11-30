import type { DateRange, RangeKey } from "./types";

/** Sales and ads numbers are reported for the store's home time zone. Override with METRICS_TIME_ZONE. */
export const METRICS_TIME_ZONE = process.env.METRICS_TIME_ZONE || "America/Los_Angeles";

export const RANGE_KEYS: RangeKey[] = ["today", "7d", "30d", "90d"];
export const DEFAULT_RANGE: RangeKey = "30d";
export const RANGE_LABEL: Record<RangeKey, string> = {
  today: "Today",
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
};

/** `?range=` value to a known key; anything else falls back to 30 days. */
export function parseRange(value: string | string[] | undefined | null): RangeKey {
  const v = Array.isArray(value) ? value[0] : value;
  return RANGE_KEYS.includes(v as RangeKey) ? (v as RangeKey) : DEFAULT_RANGE;
}

function toUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(iso: string, days: number): string {
  return new Date(toUtc(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Every date from start to end inclusive. */
export function listDays(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * Today is the running day compared with yesterday. 7, 30 and 90 days are whole days ending yesterday,
 * compared with the same number of whole days just before, so both periods have the same elapsed time.
 */
export function resolveRange(key: RangeKey, today: string): DateRange {
  if (key === "today") {
    const y = addDays(today, -1);
    return { key, start: today, end: today, prevStart: y, prevEnd: y, days: 1, partial: true, baseline: "yesterday" };
  }
  const days = key === "7d" ? 7 : key === "30d" ? 30 : 90;
  const end = addDays(today, -1);
  const start = addDays(end, -(days - 1));
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));
  return { key, start, end, prevStart, prevEnd, days, partial: false, baseline: `prior ${days}d` };
}

/** Today's date in the metrics time zone. */
export function metricsToday(now: Date = new Date(), timeZone: string = METRICS_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** "3:04 PM" in the metrics time zone. */
export function clockTime(iso: string, timeZone: string = METRICS_TIME_ZONE): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(d);
}
