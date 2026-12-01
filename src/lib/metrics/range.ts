import type { Comparison, DateRange, Granularity, RangeKey } from "./types";

/** Sales and ads numbers are reported for the store's home time zone. Override with METRICS_TIME_ZONE. */
export const METRICS_TIME_ZONE = process.env.METRICS_TIME_ZONE || "America/Los_Angeles";

/** The segmented control's quick picks. */
export const QUICK_RANGES: RangeKey[] = ["today", "7d", "30d", "90d"];
/** Calendar presets in the custom dates panel. */
export const CALENDAR_RANGES: RangeKey[] = ["mtd", "last-month", "ytd"];
export const RANGE_KEYS: RangeKey[] = [...QUICK_RANGES, ...CALENDAR_RANGES];
export const DEFAULT_RANGE: RangeKey = "30d";
export const RANGE_LABEL: Record<RangeKey, string> = {
  today: "Today",
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  mtd: "This month",
  "last-month": "Last month",
  ytd: "This year",
};

export const COMPARISONS: Comparison[] = ["previous", "year", "none"];
export const DEFAULT_COMPARISON: Comparison = "previous";
export const COMPARISON_LABEL: Record<Comparison, string> = {
  previous: "Previous period",
  year: "Same period last year",
  none: "No comparison",
};

/** Longest custom range: a full leap year. */
export const MAX_RANGE_DAYS = 366;
/** Ranges longer than this are charted by week so the chart stays readable. */
export const DAILY_CHART_MAX_DAYS = 92;
/** Earliest date a custom range may start. */
export const MIN_RANGE_DATE = "2015-01-01";

/** `?range=` value to a known key; anything else falls back to 30 days. */
export function parseRange(value: string | string[] | undefined | null): RangeKey {
  const v = Array.isArray(value) ? value[0] : value;
  return RANGE_KEYS.includes(v as RangeKey) ? (v as RangeKey) : DEFAULT_RANGE;
}

/** `?compare=` value to a known comparison; anything else is the previous period. */
export function parseComparison(value: string | string[] | undefined | null): Comparison {
  const v = Array.isArray(value) ? value[0] : value;
  return COMPARISONS.includes(v as Comparison) ? (v as Comparison) : DEFAULT_COMPARISON;
}

function toUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(iso: string, days: number): string {
  return new Date(toUtc(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Inclusive number of days from start to end. */
export function dayCount(start: string, end: string): number {
  return Math.round((toUtc(end) - toUtc(start)) / 86_400_000) + 1;
}

/** Every date from start to end inclusive. */
export function listDays(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** True for a real YYYY-MM-DD calendar date. */
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = toUtc(v);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** The same calendar day `years` away; Feb 29 becomes Feb 28 in a non-leap year. */
export function shiftYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const year = y + years;
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${year}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/** "Nov 1 to Nov 30", with years when the range is not all in the current year. */
export function customLabel(start: string, end: string, today: string): string {
  if (start === end) return start.slice(0, 4) === today.slice(0, 4) ? short(start) : `${short(start)}, ${start.slice(0, 4)}`;
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  if (sameYear && start.slice(0, 4) === today.slice(0, 4)) return `${short(start)} to ${short(end)}`;
  if (sameYear) return `${short(start)} to ${short(end)}, ${end.slice(0, 4)}`;
  return `${short(start)}, ${start.slice(0, 4)} to ${short(end)}, ${end.slice(0, 4)}`;
}

/** Start and end of a preset. Today, This month and This year include today and are still running. */
export function presetWindow(key: RangeKey, today: string): { start: string; end: string; partial: boolean } {
  switch (key) {
    case "today":
      return { start: today, end: today, partial: true };
    case "mtd":
      return { start: `${today.slice(0, 7)}-01`, end: today, partial: true };
    case "ytd":
      return { start: `${today.slice(0, 4)}-01-01`, end: today, partial: true };
    case "last-month": {
      const end = addDays(`${today.slice(0, 7)}-01`, -1);
      return { start: `${end.slice(0, 7)}-01`, end, partial: false };
    }
    default: {
      // Whole days ending yesterday, so both periods have the same elapsed time.
      const days = key === "7d" ? 7 : key === "90d" ? 90 : 30;
      const end = addDays(today, -1);
      return { start: addDays(end, -(days - 1)), end, partial: false };
    }
  }
}

function build(
  key: string,
  preset: RangeKey | null,
  label: string,
  start: string,
  end: string,
  partial: boolean,
  compare: Comparison,
): DateRange {
  const days = dayCount(start, end);
  const granularity: Granularity = days > DAILY_CHART_MAX_DAYS ? "week" : "day";
  if (compare === "none") {
    return { key, preset, label, start, end, compare, prevStart: null, prevEnd: null, days, partial, baseline: "", granularity };
  }
  if (compare === "year") {
    return {
      key, preset, label, start, end, compare, days, partial, granularity,
      prevStart: shiftYears(start, -1),
      prevEnd: shiftYears(end, -1),
      baseline: "last year",
    };
  }
  // Previous period: the same number of days just before. Today is compared with all of yesterday.
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));
  const baseline = preset === "today" ? "yesterday" : `prior ${days}d`;
  return { key, preset, label, start, end, compare, prevStart, prevEnd, days, partial, baseline, granularity };
}

/**
 * A preset range. Today is the running day compared with yesterday. 7, 30 and 90 days are whole days ending
 * yesterday. This month and This year run to today; Last month is the whole previous calendar month.
 */
export function resolveRange(key: RangeKey, today: string, compare: Comparison = DEFAULT_COMPARISON): DateRange {
  const w = presetWindow(key, today);
  return build(key, key, RANGE_LABEL[key], w.start, w.end, w.partial, compare);
}

/** A custom range that has already been validated (see parseRangeParams). Ending today means still running. */
export function resolveCustom(start: string, end: string, today: string, compare: Comparison = DEFAULT_COMPARISON): DateRange {
  return build(`${start}_${end}`, null, customLabel(start, end, today), start, end, end >= today, compare);
}

export interface RangeNotice {
  tone: "info" | "error";
  text: string;
}

export interface RangeParams {
  range?: string | string[];
  from?: string | string[];
  to?: string | string[];
  compare?: string | string[];
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/**
 * Reads ?range=, ?from=&to= and ?compare= into a range. Custom dates win over a preset. Dates after today are
 * clamped to today and ranges over a year are clamped to the last 366 days, each with a note. Anything that
 * can't be read (a bad date, start after end, a range entirely in the future) falls back to the preset with
 * a friendly error.
 */
export function parseRangeParams(params: RangeParams, today: string): { range: DateRange; notice: RangeNotice | null } {
  const compare = parseComparison(params.compare);
  const preset = parseRange(params.range);
  const from = first(params.from);
  const to = first(params.to);
  if (!from && !to) return { range: resolveRange(preset, today, compare), notice: null };

  const fail = (text: string) => ({ range: resolveRange(preset, today, compare), notice: { tone: "error" as const, text } });
  if (!from || !to) return fail("Pick both a start and an end date. Showing " + RANGE_LABEL[preset].toLowerCase() + " instead.");
  if (!isIsoDate(from) || !isIsoDate(to)) return fail(`That date range isn't valid. Showing ${RANGE_LABEL[preset].toLowerCase()} instead.`);
  if (from > to) return fail(`The start date is after the end date. Showing ${RANGE_LABEL[preset].toLowerCase()} instead.`);
  if (from > today) return fail(`That range hasn't started yet. Showing ${RANGE_LABEL[preset].toLowerCase()} instead.`);
  if (from < MIN_RANGE_DATE) return fail(`Pick dates from ${customLabel(MIN_RANGE_DATE, MIN_RANGE_DATE, today)} on. Showing ${RANGE_LABEL[preset].toLowerCase()} instead.`);

  const notes: string[] = [];
  let end = to;
  if (end > today) {
    end = today;
    notes.push("Dates after today have no numbers yet, so the range ends today.");
  }
  let start = from;
  if (dayCount(start, end) > MAX_RANGE_DAYS) {
    start = addDays(end, -(MAX_RANGE_DAYS - 1));
    notes.push(`Ranges can be up to ${MAX_RANGE_DAYS} days, so this shows the ${MAX_RANGE_DAYS} days ending ${customLabel(end, end, today)}.`);
  }
  return {
    range: resolveCustom(start, end, today, compare),
    notice: notes.length ? { tone: "info", text: notes.join(" ") } : null,
  };
}

/** Home link for a range selection; the default (30 days vs the previous period) is plain "/". */
export function rangeHref(sel: { preset?: RangeKey | null; from?: string; to?: string; compare?: Comparison }): string {
  const q = new URLSearchParams();
  if (sel.from && sel.to) {
    q.set("from", sel.from);
    q.set("to", sel.to);
  } else if (sel.preset && sel.preset !== DEFAULT_RANGE) {
    q.set("range", sel.preset);
  }
  if (sel.compare && sel.compare !== DEFAULT_COMPARISON) q.set("compare", sel.compare);
  const s = q.toString();
  return s ? `/?${s}` : "/";
}

/** The link that shows this range again (used for Retry and to keep the range when switching comparison). */
export function hrefFor(range: DateRange, compare: Comparison = range.compare): string {
  return range.preset ? rangeHref({ preset: range.preset, compare }) : rangeHref({ from: range.start, to: range.end, compare });
}

/**
 * The date windows to request from Shopify and Meta: one when the periods touch (or there is no comparison),
 * two when they don't (same period last year), so a short range never pulls a whole year of days.
 */
export function fetchWindows(range: DateRange): { since: string; until: string }[] {
  if (!range.prevStart || !range.prevEnd) return [{ since: range.start, until: range.end }];
  // Touching or a few days apart: one window (it also stops the checkout search's day of slack overlapping).
  if (addDays(range.prevEnd, 4) >= range.start && range.prevStart <= range.start) return [{ since: range.prevStart, until: range.end }];
  return [
    { since: range.prevStart, until: range.prevEnd },
    { since: range.start, until: range.end },
  ];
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
