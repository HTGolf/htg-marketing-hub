"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { SECTION_EDIT_SCHEMAS, type EditableSection } from "@/lib/ai/schemas";
import { addClarifications, briefFromForm, clarificationSchema, type Brief } from "@/lib/brief";
import { STATUSES } from "@/lib/constants";
import { insertItem, updateItem } from "@/lib/items-data";
import { requireUser } from "@/lib/supabase/server";

export async function createItem(formData: FormData) {
  const { supabase } = await requireUser();
  const result = await insertItem(supabase, {
    title: formData.get("title") ?? "",
    category: formData.get("category"),
    product_line: formData.get("product_line"),
    idea: formData.get("idea") ?? "",
    shoot_date: formData.get("shoot_date") ?? "",
    shoot_location: formData.get("shoot_location") ?? "",
    deliverables: formData.get("deliverables") ?? "",
    brief: briefFromForm(formData),
  });
  if (!result.ok) redirect(`/items/new?error=${encodeURIComponent(result.error)}`);
  revalidatePath("/items");
  redirect(`/items/${result.id}`);
}

export async function updateStatus(id: string, status: string): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  const parsed = z.enum(STATUSES).safeParse(status);
  if (!parsed.success) return { error: "Invalid status" };
  const result = await updateItem(supabase, id, { status: parsed.data });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/items/${id}`);
  return {};
}

/** Saves one hand-edited section after validating it against its zod schema. */
export async function saveSection(
  id: string,
  section: EditableSection,
  value: unknown,
): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  const schema = SECTION_EDIT_SCHEMAS[section];
  if (!schema) return { error: "Unknown section" };
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid section data" };
  }
  const column = section === "brand_check" ? "brand_check" : section;
  const { error } = await supabase
    .from("marketing_items")
    .update({ [column]: parsed.data })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/items/${id}`);
  return {};
}

export async function updateDetails(
  id: string,
  details: { idea: string; shoot_date: string | null; shoot_location: string | null; deliverables: string | null },
): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  const parsed = z
    .object({
      idea: z.string(),
      shoot_date: z.string().nullable(),
      shoot_location: z.string().nullable(),
      deliverables: z.string().nullable(),
    })
    .safeParse(details);
  if (!parsed.success) return { error: "Invalid details" };
  const result = await updateItem(supabase, id, parsed.data);
  if (!result.ok) return { error: result.error };
  revalidatePath(`/items/${id}`);
  return {};
}

/** Saves the in-depth brief fields (clarifications are kept as they are). */
export async function updateBrief(id: string, fields: Record<string, string>): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  const patch: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(fields)) patch[k] = typeof v === "string" && v.trim() ? v : null;
  const result = await updateItem(supabase, id, { brief: patch });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/items/${id}`);
  return {};
}

/**
 * Stores answers to the clarifying questions in the brief, so they reach the Creative Director and are not
 * asked again. Skipped questions are stored with an empty answer.
 */
export async function saveClarifications(
  id: string,
  pairs: { question: string; answer: string }[],
): Promise<{ error?: string; brief?: Brief | null }> {
  const { supabase } = await requireUser();
  if (!z.guid().safeParse(id).success) return { error: "Unknown item" };
  const parsed = z.array(clarificationSchema).max(4).safeParse(pairs);
  if (!parsed.success) return { error: "Those answers couldn't be saved." };
  const { data: current, error: readError } = await supabase.from("marketing_items").select("brief").eq("id", id).maybeSingle();
  if (readError) return { error: readError.message };
  if (!current) return { error: "Item not found" };
  const brief = addClarifications((current as { brief?: Brief | null }).brief, parsed.data);
  const { error } = await supabase.from("marketing_items").update({ brief }).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/items/${id}`);
  return { brief };
}
