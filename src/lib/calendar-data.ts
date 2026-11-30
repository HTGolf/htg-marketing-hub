import { isMissingTableError, type CalendarEntryRow } from "@/lib/calendar";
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
