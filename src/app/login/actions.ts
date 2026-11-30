"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect("/login?error=Enter+your+email+and+password");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect("/login?error=Invalid+email+or+password");
  redirect("/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** Always ends on the same neutral confirmation so the form never reveals whether an email exists. */
export async function requestReset(formData: FormData) {
  const email = String(formData.get("reset_email") ?? "").trim();
  if (email) {
    try {
      const h = await headers();
      const host = h.get("x-forwarded-host") ?? h.get("host");
      const proto = h.get("x-forwarded-proto") ?? "https";
      const supabase = await createClient();
      await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: host ? `${proto}://${host}/login` : undefined,
      });
    } catch {
      // Swallow errors on purpose: the response must not depend on the email.
    }
  }
  redirect("/login?reset=sent");
}
