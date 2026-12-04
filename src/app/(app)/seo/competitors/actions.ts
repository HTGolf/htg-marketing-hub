"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { readSeoConfig } from "@/lib/seo/config";
import { failC } from "@/lib/seo/competitor-store";
import { MAX_COMPETITORS, nameFromHost, normalizeCompetitorUrl } from "@/lib/seo/competitors";
import { requireUser } from "@/lib/supabase/server";

export interface CompetitorActionResult {
  error?: string;
}

const errorText = (e: { code?: string; message?: string }) => {
  const f = failC(e);
  return f.ok ? "Save failed" : f.message;
};

/** Adds a website to compare against. Nothing is fetched until someone presses Grade. */
export async function addCompetitor(formData: FormData): Promise<CompetitorActionResult> {
  const { supabase } = await requireUser();
  const cfg = readSeoConfig();
  const url = normalizeCompetitorUrl(String(formData.get("site_url") ?? ""), { ownSiteUrl: cfg.ok ? cfg.siteUrl : null });
  if (!url.ok) return { error: url.error };
  const name = String(formData.get("name") ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || nameFromHost(url.host);

  const { data: all, error: countErr } = await supabase.from("seo_competitors").select("id").limit(MAX_COMPETITORS + 1);
  if (countErr) return { error: errorText(countErr) };
  if ((all?.length ?? 0) >= MAX_COMPETITORS) return { error: `You can compare up to ${MAX_COMPETITORS} sites. Remove one first.` };

  const { data: existing } = await supabase.from("seo_competitors").select("id").eq("site_url", url.siteUrl).maybeSingle();
  if (existing) return { error: "That site is already on the list." };

  const { data, error } = await supabase.from("seo_competitors").insert({ name, site_url: url.siteUrl }).select("id").single();
  if (error || !data) {
    if (error?.code === "23505") return { error: "That site is already on the list." };
    return { error: error ? errorText(error) : "Couldn't add the site." };
  }
  revalidatePath("/seo/competitors");
  redirect(`/seo/competitors/${data.id}?grade=1`);
}

/** Removes a competitor and its grading runs. */
export async function removeCompetitor(id: string): Promise<CompetitorActionResult> {
  const { supabase } = await requireUser();
  if (!z.guid().safeParse(id).success) return { error: "Unknown competitor" };
  // The database removes the runs with it (on delete cascade); deleting them first keeps that explicit.
  await supabase.from("seo_competitor_audits").delete().eq("competitor_id", id);
  const { error } = await supabase.from("seo_competitors").delete().eq("id", id);
  if (error) return { error: errorText(error) };
  revalidatePath("/seo/competitors");
  redirect("/seo/competitors");
}
