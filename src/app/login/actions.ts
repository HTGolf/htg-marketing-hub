"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  // Where to land after sign-in, query included (inside the Shopify admin: its embedded/host/shop params).
  const next = safeNext(String(formData.get("next") ?? ""));
  const back = (error: string) => {
    const q = new URLSearchParams({ error });
    if (next !== "/") q.set("next", next);
    return `/login?${q}`;
  };
  if (!email || !password) redirect(back("Enter your email and password"));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect(back("Invalid email or password"));
  redirect(next);
}

export async function signOut() {
  const supabase = await createClient();
  // This device only: the default (global) would also end the user's sessions on every other device.
  await supabase.auth.signOut({ scope: "local" });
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
