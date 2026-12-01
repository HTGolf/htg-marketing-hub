/**
 * Writes to marketing_items shared by the server actions and the assistant, so both go through the same
 * validation and the assistant can never write anything the UI could not.
 */
import { z } from "zod";
import { newItemSchema } from "@/lib/ai/schemas";
import { isValidIsoDate } from "@/lib/calendar";
import { CATEGORIES, PRODUCT_LINES, STATUSES } from "@/lib/constants";
import type { ServerSupabase } from "@/lib/supabase/server";

const blankToNull = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

const optionalText = z.string().nullable().optional().transform((v) => (v === undefined ? undefined : blankToNull(v)));

/** A partial update to an item's plain fields. Omitted keys are left alone; null or "" clears an optional field. */
export const itemPatchSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200, "Title is too long").optional(),
    category: z.enum(CATEGORIES, { message: "Unknown category" }).optional(),
    product_line: z.enum(PRODUCT_LINES, { message: "Unknown product line" }).optional(),
    idea: z.string().max(5000, "Idea is too long").optional(),
    status: z.enum(STATUSES, { message: "Unknown status" }).optional(),
    shoot_date: optionalText.refine((v) => v == null || isValidIsoDate(v), { message: "Shoot date must be a real date" }),
    shoot_location: optionalText,
    deliverables: optionalText,
  })
  .strict();

export type ItemPatchInput = z.input<typeof itemPatchSchema>;
export type ItemPatch = z.output<typeof itemPatchSchema>;

/** Fields an item patch may touch, in display order. */
export const ITEM_PATCH_FIELDS = [
  "title",
  "category",
  "product_line",
  "status",
  "idea",
  "shoot_date",
  "shoot_location",
  "deliverables",
] as const;

export type WriteResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Invalid input";

/** Validates and inserts a new item. Same schema as the New item form. */
export async function insertItem(supabase: ServerSupabase, input: unknown): Promise<WriteResult<{ id: string }>> {
  const parsed = newItemSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (parsed.data.shoot_date && !isValidIsoDate(parsed.data.shoot_date)) {
    return { ok: false, error: "Shoot date must be a real date" };
  }
  const { data, error } = await supabase.from("marketing_items").insert(parsed.data).select("id").single();
  if (error || !data) return { ok: false, error: error?.message ?? "Save failed" };
  return { ok: true, id: String(data.id) };
}

/** Validates and applies a partial update to an item. */
export async function updateItem(supabase: ServerSupabase, id: string, input: unknown): Promise<WriteResult> {
  if (!z.guid().safeParse(id).success) return { ok: false, error: "Unknown item" };
  const parsed = itemPatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const patch = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
  if (Object.keys(patch).length === 0) return { ok: false, error: "Nothing to change" };
  const { data, error } = await supabase.from("marketing_items").update(patch).eq("id", id).select("id");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) return { ok: false, error: "Item not found" };
  return { ok: true };
}
