"use server";

import { redirect } from "next/navigation";
import { validateNewPassword } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function setPassword(formData: FormData) {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const invalid = validateNewPassword(password, confirm);
  if (invalid) redirect(`/set-password?error=${encodeURIComponent(invalid)}`);

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login?error=link");

  const { error } = await supabase.auth.updateUser({ password });
  if (error) redirect(`/set-password?error=${encodeURIComponent("Could not save your password. Try again.")}`);
  redirect("/");
}
