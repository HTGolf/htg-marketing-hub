"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  SECTION_EDIT_SCHEMAS,
  newItemSchema,
  type EditableSection,
} from "@/lib/ai/schemas";
import { STATUSES } from "@/lib/constants";
import { requireUser } from "@/lib/supabase/server";

export async function createItem(formData: FormData) {
  const { supabase } = await requireUser();
  const parsed = newItemSchema.safeParse({
    title: formData.get("title") ?? "",
    category: formData.get("category"),
    product_line: formData.get("product_line"),
    idea: formData.get("idea") ?? "",
    shoot_date: formData.get("shoot_date") ?? "",
    shoot_location: formData.get("shoot_location") ?? "",
    deliverables: formData.get("deliverables") ?? "",
  });
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Invalid input";
    redirect(`/items/new?error=${encodeURIComponent(msg)}`);
  }
  const { data, error } = await supabase
    .from("marketing_items")
    .insert(parsed.data)
    .select("id")
    .single();
  if (error || !data) redirect(`/items/new?error=${encodeURIComponent(error?.message ?? "Save failed")}`);
  revalidatePath("/items");
  redirect(`/items/${data.id}`);
}

export async function updateStatus(id: string, status: string): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  const parsed = z.enum(STATUSES).safeParse(status);
  if (!parsed.success) return { error: "Invalid status" };
  const { error } = await supabase.from("marketing_items").update({ status: parsed.data }).eq("id", id);
  if (error) return { error: error.message };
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
  const clean = (v: string | null) => (v && v.trim() ? v.trim() : null);
  const { error } = await supabase
    .from("marketing_items")
    .update({
      idea: parsed.data.idea,
      shoot_date: clean(parsed.data.shoot_date),
      shoot_location: clean(parsed.data.shoot_location),
      deliverables: clean(parsed.data.deliverables),
    })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/items/${id}`);
  return {};
}
