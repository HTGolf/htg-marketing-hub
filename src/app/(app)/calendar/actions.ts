"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CALENDAR_SETUP_MESSAGE, isMissingTableError } from "@/lib/calendar";
import { calendarEntrySchema } from "@/lib/calendar-schema";
import { requireUser } from "@/lib/supabase/server";

export interface EntryResult {
  error?: string;
  /** Field the error belongs to, when it is a validation error. */
  field?: string;
}

function refresh() {
  revalidatePath("/calendar");
  revalidatePath("/");
}

/** Creates an entry, or updates it when `id` is given. Validated with the same schema the dialog uses. */
export async function saveEntry(input: unknown, id?: string): Promise<EntryResult> {
  const { supabase } = await requireUser();
  const parsed = calendarEntrySchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "Invalid entry", field: String(issue?.path[0] ?? "") };
  }
  if (id !== undefined && !z.guid().safeParse(id).success) return { error: "Unknown entry" };
  const { error } = id
    ? await supabase.from("calendar_entries").update(parsed.data).eq("id", id)
    : await supabase.from("calendar_entries").insert(parsed.data);
  if (error) return { error: isMissingTableError(error) ? CALENDAR_SETUP_MESSAGE : error.message };
  refresh();
  return {};
}

export async function deleteEntry(id: string): Promise<EntryResult> {
  const { supabase } = await requireUser();
  if (!z.guid().safeParse(id).success) return { error: "Unknown entry" };
  const { error } = await supabase.from("calendar_entries").delete().eq("id", id);
  if (error) return { error: isMissingTableError(error) ? CALENDAR_SETUP_MESSAGE : error.message };
  refresh();
  return {};
}
