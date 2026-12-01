/** Small shared pieces for the item photo and helper API routes. */
import { NextResponse } from "next/server";
import { z } from "zod";
import { AI_ERROR_MESSAGES } from "@/lib/ai/errors";
import { AiApiError, AiConfigError } from "@/lib/ai/run";
import { SpendCapError } from "@/lib/ai/spend-cap";
import { ImageProviderError } from "@/lib/images/types";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";

export const jsonError = (status: number, error: string, code?: string) =>
  NextResponse.json({ error, ...(code ? { code } : {}) }, { status });

export type ItemContext =
  | { ok: true; supabase: ServerSupabase; userId: string; itemId: string }
  | { ok: false; response: NextResponse };

/** Signed-in user and an item id that exists. Every photo route starts here. */
export async function requireItem(params: Promise<{ id: string }>): Promise<ItemContext> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, response: jsonError(401, "Not signed in") };
  const { id } = await params;
  if (!z.guid().safeParse(id).success) return { ok: false, response: jsonError(404, "Item not found.") };
  const { data, error } = await supabase.from("marketing_items").select("id").eq("id", id).maybeSingle();
  if (error || !data) return { ok: false, response: jsonError(404, "Item not found.") };
  return { ok: true, supabase, userId: auth.user.id, itemId: id };
}

/** Any failure as a plain sentence; raw API bodies stay on the server. */
export function errorResponse(e: unknown, where: string): NextResponse {
  if (e instanceof SpendCapError) return jsonError(402, e.message, "spend_cap");
  if (e instanceof AiConfigError) return jsonError(503, e.message, "config");
  if (e instanceof AiApiError) return jsonError(e.friendly.status, e.message, e.friendly.kind);
  if (e instanceof ImageProviderError) return jsonError(e.status, e.message, "image_provider");
  const message = e instanceof Error && e.message && !/[{}]/.test(e.message) ? e.message : AI_ERROR_MESSAGES.generic;
  console.error(`[api] ${where} failed`, e instanceof Error ? e.name : typeof e);
  return jsonError(500, message);
}
