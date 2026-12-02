/** Shared start of every library API route: a signed-in user. */
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import type { NextResponse } from "next/server";

export type UserContext = { ok: true; supabase: ServerSupabase; userId: string } | { ok: false; response: NextResponse };

export async function requireUser(): Promise<UserContext> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, response: jsonError(401, "Not signed in") };
  return { ok: true, supabase, userId: data.user.id };
}

/** An optional item to file new assets under; it must exist. */
export async function checkItem(supabase: ServerSupabase, itemId: string | null | undefined): Promise<string | null | false> {
  if (!itemId) return null;
  if (!z.guid().safeParse(itemId).success) return false;
  const { data } = await supabase.from("marketing_items").select("id").eq("id", itemId).maybeSingle();
  return data ? itemId : false;
}
