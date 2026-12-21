/**
 * Server-only Supabase client with the service role key, for protected email operations and work without a signed-in user (the daily
 * agents cron). It bypasses row level security, so it is used by verified cron, email and webhook routes, and
 * never in browser code. The key is read from SUPABASE_SERVICE_ROLE_KEY: never NEXT_PUBLIC, never logged.
 */
import { createClient } from "@supabase/supabase-js";
import type { ServerSupabase } from "./server";

export function hasServiceRole(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.SUPABASE_SERVICE_ROLE_KEY?.trim() && env.NEXT_PUBLIC_SUPABASE_URL?.trim());
}

/** Null when the key isn't set: scheduled runs are then off. */
export function createAdminClient(): ServerSupabase | null {
  if (!hasServiceRole()) return null;
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // Same query builder as the cookie-based server client; only the credentials differ.
  return client as unknown as ServerSupabase;
}
