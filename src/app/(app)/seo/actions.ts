"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isMissingTableError } from "@/lib/calendar";
import { allowLocal, readSeoConfig } from "@/lib/seo/config";
import { CONTACT_PLACEHOLDER, buildBoilerplate, parseBacklinkBulk } from "@/lib/seo/press";
import { backlinkSchema, pressEditSchema, questionResultSchema, questionSchema, trackerSchema } from "@/lib/seo/press-data";
import { SEO_SETUP_MESSAGE } from "@/lib/seo/store";
import { requireUser } from "@/lib/supabase/server";

export interface ActionResult {
  error?: string;
  added?: number;
  skipped?: string[];
}

const dbError = (e: { code?: string; message?: string }) => (isMissingTableError(e) ? SEO_SETUP_MESSAGE : (e.message ?? "Save failed"));
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the fields and try again.";
const guid = z.guid();

/** New press release, from a marketing item or from scratch. Starts with the brand boilerplate; no AI yet. */
export async function createPress(formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const topic = String(formData.get("topic") ?? "").trim().slice(0, 2000);
  const rawItem = String(formData.get("item_id") ?? "");
  const itemId = guid.safeParse(rawItem).success ? rawItem : null;
  if (!topic && !itemId) return { error: "Write what the release is about, or pick an item." };
  const { data: vision } = await supabase.from("brand_vision").select("content").maybeSingle();
  const cfg = readSeoConfig();
  const { data, error } = await supabase
    .from("seo_press_releases")
    .insert({
      topic,
      item_id: itemId,
      boilerplate: buildBoilerplate((vision?.content as string | undefined) ?? "", cfg.ok ? cfg.siteUrl : null),
      contact: CONTACT_PLACEHOLDER,
    })
    .select("id")
    .single();
  if (error || !data) return { error: error ? dbError(error) : "Couldn't create the release." };
  revalidatePath("/seo/press");
  redirect(`/seo/press/${data.id}`);
}

export async function savePress(id: string, input: unknown): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!guid.safeParse(id).success) return { error: "Unknown press release" };
  const parsed = pressEditSchema.safeParse(input);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { error } = await supabase.from("seo_press_releases").update(parsed.data).eq("id", id);
  if (error) return { error: dbError(error) };
  revalidatePath(`/seo/press/${id}`);
  revalidatePath("/seo/press");
  return {};
}

export async function saveTracker(id: string, formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!guid.safeParse(id).success) return { error: "Unknown press release" };
  const parsed = trackerSchema.safeParse(Object.fromEntries(["status", "submitted_on", "cost_usd", "package_name", "report_url"].map((k) => [k, String(formData.get(k) ?? "")])));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { error } = await supabase.from("seo_press_releases").update(parsed.data).eq("id", id);
  if (error) return { error: dbError(error) };
  revalidatePath(`/seo/press/${id}`);
  revalidatePath("/seo/press");
  return {};
}

export async function deletePress(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!guid.safeParse(id).success) return { error: "Unknown press release" };
  const { error } = await supabase.from("seo_press_releases").delete().eq("id", id);
  if (error) return { error: dbError(error) };
  revalidatePath("/seo/press");
  redirect("/seo/press");
}

/** One link from the form, or many pasted (one per line). */
export async function addBacklinks(pressId: string, formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!guid.safeParse(pressId).success) return { error: "Unknown press release" };
  const bulk = String(formData.get("bulk") ?? "").trim();
  let rows: z.output<typeof backlinkSchema>[] = [];
  let skipped: string[] = [];
  if (bulk) {
    const parsed = parseBacklinkBulk(bulk, { allowLocal: allowLocal() });
    rows = parsed.rows;
    skipped = parsed.skipped;
    if (!rows.length) return { error: "No https links found. Put one link per line, starting with https://.", skipped };
  } else {
    const parsed = backlinkSchema.safeParse({
      url: String(formData.get("url") ?? ""),
      outlet: String(formData.get("outlet") ?? ""),
      found_on: String(formData.get("found_on") ?? "") || null,
      dofollow: String(formData.get("dofollow") ?? "unknown"),
    });
    if (!parsed.success) return { error: firstIssue(parsed.error) };
    rows = [parsed.data];
  }
  const { error } = await supabase.from("seo_backlinks").insert(rows.map((r) => ({ ...r, press_id: pressId })));
  if (error) return { error: dbError(error) };
  revalidatePath(`/seo/press/${pressId}`);
  revalidatePath("/seo/press");
  return { added: rows.length, skipped };
}

export async function deleteBacklink(pressId: string, id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!guid.safeParse(id).success) return { error: "Unknown link" };
  const { error } = await supabase.from("seo_backlinks").delete().eq("id", id);
  if (error) return { error: dbError(error) };
  revalidatePath(`/seo/press/${pressId}`);
  revalidatePath("/seo/press");
  return {};
}

export async function addQuestion(formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const parsed = questionSchema.safeParse({ question: String(formData.get("question") ?? "") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { error } = await supabase.from("seo_questions").insert(parsed.data);
  if (error) return { error: dbError(error) };
  revalidatePath("/seo/search");
  return {};
}

export async function deleteQuestion(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!guid.safeParse(id).success) return { error: "Unknown question" };
  const { error } = await supabase.from("seo_questions").delete().eq("id", id);
  if (error) return { error: dbError(error) };
  revalidatePath("/seo/search");
  return {};
}

export async function addQuestionResult(formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const parsed = questionResultSchema.safeParse(
    Object.fromEntries(["question_id", "checked_on", "engine", "mentioned", "notes"].map((k) => [k, String(formData.get(k) ?? "")])),
  );
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { error } = await supabase.from("seo_question_results").insert(parsed.data);
  if (error) return { error: dbError(error) };
  revalidatePath("/seo/search");
  return {};
}
