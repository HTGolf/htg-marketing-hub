/**
 * Pure date and layout helpers for the marketing calendar.
 * Everything works on plain calendar dates ("2026-12-13"), never on time-zone-shifted Date objects.
 * Weeks start on Sunday (US).
 */
import { teamDate } from "@/lib/agents/schedule";
import type { Channel, EntryStatus } from "@/lib/constants";

export interface YearMonth {
  year: number;
  month: number; // 1-12
}

/** One thing on the calendar: a stored entry, a shoot derived from a marketing item, or an Instagram post. */
export interface CalItem {
  key: string;
  kind: "entry" | "shoot" | "instagram";
  title: string;
  channel: Channel | "Shoot";
  start: string;
  /** Inclusive last day. Equal to `start` for single-day items. */
  end: string;
  status?: EntryStatus;
  /** Linked or source marketing item. */
  itemId?: string | null;
  entryId?: string;
  /** Instagram post id (kind "instagram"). */
  postId?: string;
}

export interface CalendarEntryRow {
  id: string;
  title: string;
  channel: Channel;
  start_date: string;
  end_date: string | null;
  status: EntryStatus;
  notes: string | null;
  item_id: string | null;
}

export interface ShootSource {
  id: string;
  title: string;
  shoot_date: string | null;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const pad = (n: number) => String(n).padStart(2, "0");

export function toIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

export function parseIso(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** True for a real calendar date such as "2028-02-29" (and false for "2027-02-29"). */
export function isValidIsoDate(iso: string): boolean {
  const p = parseIso(iso);
  return Boolean(p && p.month >= 1 && p.month <= 12 && p.day >= 1 && p.day <= daysInMonth(p.year, p.month));
}

export function addDays(iso: string, days: number): string {
  const p = parseIso(iso);
  if (!p) return iso;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(iso: string): number {
  const p = parseIso(iso);
  if (!p) return 0;
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}

export function monthKey(ym: YearMonth): string {
  return `${String(ym.year).padStart(4, "0")}-${pad(ym.month)}`;
}

export function monthLabel(ym: YearMonth): string {
  return `${MONTH_NAMES[ym.month - 1]} ${ym.year}`;
}

export function monthOf(iso: string): YearMonth {
  const p = parseIso(iso);
  return p ? { year: p.year, month: p.month } : { year: 1970, month: 1 };
}

/** Reads `?month=2026-12`; anything missing or invalid falls back to the month of `fallbackIso`. */
export function parseMonthParam(value: string | undefined | null, fallbackIso: string): YearMonth {
  const m = /^(\d{4})-(\d{2})$/.exec(value ?? "");
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (year >= 1970 && year <= 2200 && month >= 1 && month <= 12) return { year, month };
  }
  return monthOf(fallbackIso);
}

export function shiftMonth(ym: YearMonth, delta: number): YearMonth {
  const index = ym.year * 12 + (ym.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12 + 12) % 12 + 1 };
}

export function firstOfMonth(ym: YearMonth): string {
  return toIso(ym.year, ym.month, 1);
}

export function lastOfMonth(ym: YearMonth): string {
  return toIso(ym.year, ym.month, daysInMonth(ym.year, ym.month));
}

/**
 * The visible grid for a month: whole weeks (Sunday first), each an array of 7 ISO dates,
 * including the trailing/leading days of the neighbouring months. 4 to 6 weeks.
 */
export function monthGrid(ym: YearMonth): string[][] {
  const first = firstOfMonth(ym);
  const last = lastOfMonth(ym);
  const gridStart = addDays(first, -weekdayOf(first));
  const gridEnd = addDays(last, 6 - weekdayOf(last));
  const weeks: string[][] = [];
  for (let start = gridStart; start <= gridEnd; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return weeks;
}

/** Inclusive number of days an item covers. */
export function spanDays(item: Pick<CalItem, "start" | "end">): number {
  const a = parseIso(item.start);
  const b = parseIso(item.end);
  if (!a || !b) return 1;
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000) + 1;
}

export function overlaps(item: Pick<CalItem, "start" | "end">, from: string, to: string): boolean {
  return item.start <= to && item.end >= from;
}

export interface WeekBar {
  item: CalItem;
  /** 1-based grid columns, `colEnd` inclusive. */
  colStart: number;
  colEnd: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

const sortItems = (a: CalItem, b: CalItem) =>
  a.start.localeCompare(b.start) ||
  spanDays(b) - spanDays(a) ||
  (a.kind === b.kind ? 0 : a.kind === "shoot" ? -1 : 1) ||
  a.title.localeCompare(b.title) ||
  a.key.localeCompare(b.key);

/**
 * Lays the items touching one week out as bars: each bar gets the columns it covers within the week
 * and the first free lane (row), so overlapping items stack instead of overdrawing.
 */
export function layoutWeek(week: string[], items: CalItem[]): WeekBar[] {
  const from = week[0];
  const to = week[week.length - 1];
  const bars: WeekBar[] = [];
  const laneEnds: number[] = []; // last occupied column per lane
  for (const item of items.filter((i) => overlaps(i, from, to)).sort(sortItems)) {
    const colStart = item.start < from ? 1 : week.indexOf(item.start) + 1;
    const colEnd = item.end > to ? week.length : week.indexOf(item.end) + 1;
    let lane = laneEnds.findIndex((end) => end < colStart);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(colEnd);
    } else {
      laneEnds[lane] = colEnd;
    }
    bars.push({ item, colStart, colEnd, lane, continuesBefore: item.start < from, continuesAfter: item.end > to });
  }
  return bars;
}

/** Items per day for every day in [from, to] that has at least one (used by the phone agenda). */
export function itemsByDay(items: CalItem[], from: string, to: string): Map<string, CalItem[]> {
  const out = new Map<string, CalItem[]>();
  for (const item of [...items].sort(sortItems)) {
    if (!overlaps(item, from, to)) continue;
    const stop = item.end < to ? item.end : to;
    for (let d = item.start > from ? item.start : from; d <= stop; d = addDays(d, 1)) {
      const list = out.get(d) ?? [];
      list.push(item);
      out.set(d, list);
    }
  }
  return new Map([...out.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Items grouped by the day they start (or by the first day of the range when they began earlier).
 * A multi-day item appears once, which keeps a phone agenda short.
 */
export function itemsByStartDay(items: CalItem[], from: string, to: string): Map<string, CalItem[]> {
  const out = new Map<string, CalItem[]>();
  for (const item of [...items].sort(sortItems)) {
    if (!overlaps(item, from, to)) continue;
    const day = item.start > from ? item.start : from;
    out.set(day, [...(out.get(day) ?? []), item]);
  }
  return new Map([...out.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function entryToItem(row: CalendarEntryRow): CalItem {
  const end = row.end_date && row.end_date >= row.start_date ? row.end_date : row.start_date;
  return {
    key: `entry:${row.id}`,
    kind: "entry",
    title: row.title,
    channel: row.channel,
    start: row.start_date,
    end,
    status: row.status,
    itemId: row.item_id,
    entryId: row.id,
  };
}

/** Marketing items with a shoot date appear as "Shoot" entries. Derived at render time, never stored. */
export function shootsToItems(items: ShootSource[]): CalItem[] {
  return items
    .filter((i): i is ShootSource & { shoot_date: string } => Boolean(i.shoot_date && isValidIsoDate(i.shoot_date)))
    .map((i) => ({
      key: `shoot:${i.id}`,
      kind: "shoot" as const,
      title: i.title,
      channel: "Shoot" as const,
      start: i.shoot_date,
      end: i.shoot_date,
      itemId: i.id,
    }));
}

export interface InstagramCalSource {
  id: string;
  caption: string;
  status: "scheduled" | "publishing" | "published" | string;
  /** Scheduled time, or when it was published (an instant). */
  at: string;
}

/**
 * Scheduled and published Instagram posts on the day they go out in the team's time zone (Los Angeles), and drafts
 * on their planned day ("Instagram draft: …"), under Organic social. Derived at render time, never stored as calendar entries.
 */
export function instagramToItems(posts: InstagramCalSource[]): CalItem[] {
  return posts
    .filter((p) => p.at && !Number.isNaN(Date.parse(p.at)))
    .map((p) => {
      const day = teamDate(new Date(p.at));
      const words = p.caption.replace(/\s+/g, " ").trim();
      const snippet = words.length > 40 ? `${words.slice(0, 40).replace(/\s+\S*$/, "")}…` : words;
      return {
        key: `instagram:${p.id}`,
        kind: "instagram" as const,
        title: `${p.status === "draft" || p.status === "failed" ? "Instagram draft" : "Instagram"}: ${snippet || "post"}`,
        channel: "Organic social" as const,
        start: day,
        end: day,
        status: p.status === "published" ? ("Live" as const) : ("Planned" as const),
        postId: p.id,
      };
    });
}

/** The next `limit` dated things from `today` on (items already under way count), soonest first. */
export function upNext(items: CalItem[], today: string, limit = 5): CalItem[] {
  const from = (i: CalItem) => (i.start > today ? i.start : today);
  return items
    .filter((i) => i.end >= today && i.status !== "Done")
    .sort((a, b) => from(a).localeCompare(from(b)) || sortItems(a, b))
    .slice(0, limit);
}

/** Does this error mean the calendar table has not been created yet (migration 0002 not run)? */
export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "PGRST205" || error.code === "42P01") return true;
  return /could not find the table|relation .* does not exist/i.test(error.message ?? "");
}

export const CALENDAR_SETUP_MESSAGE = "Calendar isn't set up yet. Run migration 0002 in Supabase.";
