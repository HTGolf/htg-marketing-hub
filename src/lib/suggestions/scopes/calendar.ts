/** The marketing calendar: what is planned over the next eight weeks, and where the gaps are. */
import { addDays, entryToItem, overlaps, shootsToItems, type CalItem, type CalendarEntryRow } from "@/lib/calendar";
import { loadEntries } from "@/lib/calendar-data";
import { CHANNELS } from "@/lib/constants";
import { todayIso } from "@/lib/format";
import type { ScopeInput, SuggestionScope } from "../scope";

export const CALENDAR_SCOPE_KEY = "upcoming";
const WEEKS = 8;
const MAX_LISTED = 40;

/** Pure: the next WEEKS weeks from `today`, with per-week counts, empty weeks and channels with nothing planned. */
export function calendarInput(entries: CalendarEntryRow[], shoots: { id: string; title: string; shoot_date: string | null }[], today: string): ScopeInput {
  const until = addDays(today, WEEKS * 7 - 1);
  const items: CalItem[] = [...entries.map(entryToItem), ...shootsToItems(shoots)]
    .filter((i) => overlaps(i, today, until) && i.status !== "Done")
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  const weeks = Array.from({ length: WEEKS }, (_, w) => {
    const from = addDays(today, w * 7);
    const to = addDays(from, 6);
    const inWeek = items.filter((i) => overlaps(i, from, to));
    return { from, to, planned: inWeek.length, channels: [...new Set(inWeek.map((i) => i.channel))].sort() };
  });
  const used = new Set(items.map((i) => i.channel));
  // Recent history: what ran in the last four weeks, by channel.
  const since = addDays(today, -28);
  const recent: Record<string, number> = {};
  for (const e of entries) {
    const item = entryToItem(e);
    if (overlaps(item, since, addDays(today, -1))) recent[item.channel] = (recent[item.channel] ?? 0) + 1;
  }
  return {
    summary: {
      today,
      window: { from: today, to: until, weeks: WEEKS },
      planned: items.slice(0, MAX_LISTED).map((i) => ({
        title: i.title,
        channel: i.channel,
        from: i.start,
        to: i.end,
        status: i.kind === "shoot" ? "shoot day" : (i.status ?? "Planned"),
      })),
      planned_total: items.length,
      weeks,
      empty_weeks: weeks.filter((w) => w.planned === 0).map((w) => `${w.from} to ${w.to}`),
      channels_with_nothing_planned: CHANNELS.filter((c) => !used.has(c)),
      last_4_weeks_by_channel: recent,
    },
  };
}

export const calendarScope: SuggestionScope = {
  about: "the marketing calendar for the next eight weeks",
  guidance:
    "Suggest how to fill gaps and balance the plan: empty weeks, channels with nothing planned, clusters of activity, shoots without matching ads or emails, and anything still Planned that should be confirmed. Cite the dates and titles you are looking at.",
  normalizeKey(key) {
    return key === CALENDAR_SCOPE_KEY ? key : null;
  },
  async buildInput(supabase) {
    const today = todayIso();
    const [loaded, { data: shoots }] = await Promise.all([
      loadEntries(supabase),
      supabase.from("marketing_items").select("id,title,shoot_date").gte("shoot_date", today).order("shoot_date", { ascending: true }).limit(200),
    ]);
    if (!loaded.ok) return null;
    return calendarInput(loaded.entries, (shoots ?? []) as { id: string; title: string; shoot_date: string | null }[], today);
  },
};
