import { z } from "zod";
import { CALENDAR_SETUP_MESSAGE, isMissingTableError, type CalendarEntryRow } from "@/lib/calendar";
import { calendarEntrySchema } from "@/lib/calendar-schema";
import type { ServerSupabase } from "@/lib/supabase/server";

export const ENTRY_COLUMNS = "id,title,channel,start_date,end_date,status,notes,item_id";

export type EntriesResult =
  | { ok: true; entries: CalendarEntryRow[] }
  | { ok: false; missing: boolean; message: string };

/**
 * Loads calendar entries. A missing table (migration 0002 not run) is reported as `missing`,
 * never thrown, so pages can show a calm notice and carry on.
 * The table is small (a few hundred rows at most), so it is read whole and filtered in the page.
 */
export async function loadEntries(supabase: ServerSupabase): Promise<EntriesResult> {
  try {
    const { data, error } = await supabase
      .from("calendar_entries")
      .select(ENTRY_COLUMNS)
      .order("start_date", { ascending: true })
      .limit(2000);
    if (error) return { ok: false, missing: isMissingTableError(error), message: error.message };
    return { ok: true, entries: (data ?? []) as CalendarEntryRow[] };
  } catch (e) {
    return { ok: false, missing: false, message: e instanceof Error ? e.message : "Could not load the calendar" };
  }
}

export type SaveEntryResult = { ok: true; id: string } | { ok: false; error: string; field?: string };

/**
 * Creates an entry, or updates it when `id` is given. Shared by the calendar dialog's server action and the
 * assistant: always validated with the same schema the dialog uses.
 */
export async function saveCalendarEntry(supabase: ServerSupabase, input: unknown, id?: string): Promise<SaveEntryResult> {
  const parsed = calendarEntrySchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.message ?? "Invalid entry", field: String(issue?.path[0] ?? "") };
  }
  if (id !== undefined && !z.guid().safeParse(id).success) return { ok: false, error: "Unknown entry" };
  const { data, error } = id
    ? await supabase.from("calendar_entries").update(parsed.data).eq("id", id).select("id")
    : await supabase.from("calendar_entries").insert(parsed.data).select("id");
  if (error) return { ok: false, error: isMissingTableError(error) ? CALENDAR_SETUP_MESSAGE : error.message };
  const row = data?.[0];
  if (!row) return { ok: false, error: id ? "Entry not found" : "Save failed" };
  return { ok: true, id: String(row.id) };
}

/** One entry by id, or null. */
export async function getCalendarEntry(supabase: ServerSupabase, id: string): Promise<CalendarEntryRow | null> {
  if (!z.guid().safeParse(id).success) return null;
  const { data } = await supabase.from("calendar_entries").select(ENTRY_COLUMNS).eq("id", id).maybeSingle();
  return (data as CalendarEntryRow | null) ?? null;
}
