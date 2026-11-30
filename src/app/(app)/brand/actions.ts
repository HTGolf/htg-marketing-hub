"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";

export async function saveBrandVision(formData: FormData) {
  const { supabase } = await requireUser();
  const content = String(formData.get("content") ?? "").trim();
  if (!content) redirect("/brand?error=Brand+vision+cannot+be+empty");
  const { error } = await supabase.from("brand_vision").upsert({ id: true, content });
  if (error) redirect(`/brand?error=${encodeURIComponent(error.message)}`);
  redirect("/brand?saved=1");
}
