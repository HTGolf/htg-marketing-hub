/** Small shared pieces for the SEO API routes. */
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";

export type SeoContext = { ok: true; supabase: ServerSupabase; id: string } | { ok: false; response: Response };

/** Signed-in user and a well-formed id. */
export async function requireSeo(params?: Promise<{ id: string }>): Promise<SeoContext> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, response: jsonError(401, "Not signed in") };
  if (!params) return { ok: true, supabase, id: "" };
  const { id } = await params;
  if (!z.guid().safeParse(id).success) return { ok: false, response: jsonError(404, "Not found.") };
  return { ok: true, supabase, id };
}
