"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";

export async function saveCap(formData: FormData) {
  const { supabase } = await requireUser();
  const parsed = z.coerce.number().min(0).max(1_000_000).safeParse(formData.get("cap"));
  if (!parsed.success) redirect("/settings?error=Enter+a+valid+amount");
  const { error } = await supabase.from("settings").upsert({ id: true, monthly_cap_usd: parsed.data });
  if (error) redirect(`/settings?error=${encodeURIComponent(error.message)}`);
  redirect("/settings?saved=1");
}
