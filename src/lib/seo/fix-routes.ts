/** Shared start of the Fix API routes: a signed-in person, the audited site, a connected Shopify store. */
import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, jsonError } from "@/lib/api-route";
import { nameFromEmail } from "@/lib/instagram/store";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { readSeoConfig } from "./config";
import { FixMissingError } from "./fix-store";
import type { FixOutcome } from "./fix-service";
import { liveAdminClient, type AdminClient } from "./shopify-seo";

export type FixContext =
  | { ok: true; supabase: ServerSupabase; userId: string; userName: string | null; origin: string; client: AdminClient }
  | { ok: false; response: NextResponse };

export const SHOPIFY_NOT_CONNECTED = "Shopify isn't connected, so the hub can't change the store. See Connecting Shopify in the README.";

/** `shopify: false` for routes that don't talk to Shopify (ticks). */
export async function requireFix(opts: { shopify?: boolean } = {}): Promise<FixContext> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, response: jsonError(401, "Not signed in") };
  const cfg = readSeoConfig();
  if (!cfg.ok) return { ok: false, response: jsonError(503, cfg.message, "not_set_up") };
  const client = liveAdminClient();
  if (opts.shopify !== false && !client) return { ok: false, response: jsonError(503, SHOPIFY_NOT_CONNECTED, "not_connected") };
  return { ok: true, supabase, userId: data.user.id, userName: nameFromEmail(data.user.email), origin: cfg.origin, client: client! };
}

export const fieldSchema = z.enum(["seo_title", "seo_description", "image_alt"]);
export const pageUrlSchema = z.string().url().max(2000);

export const respond = (out: FixOutcome) => NextResponse.json(out.body, { status: out.status });

/** The setup message for a missing migration 0010, else the usual plain error. */
export function fixErrorResponse(e: unknown, where: string): NextResponse {
  if (e instanceof FixMissingError) return jsonError(503, e.message, "setup");
  return errorResponse(e, where);
}
