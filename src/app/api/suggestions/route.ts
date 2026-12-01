/**
 * Saved AI suggestions. GET reads the saved set and whether the data changed (never calls a model).
 * POST writes fresh suggestions, only when someone presses Get or Refresh.
 */
import { NextResponse } from "next/server";
import { errorResponse, jsonError } from "@/lib/api-route";
import { generateSuggestions, getSuggestionState } from "@/lib/suggestions";
import { isScopeName } from "@/lib/suggestions/names";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function signedIn() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, user: data.user } : null;
}

export async function GET(request: Request) {
  const ctx = await signedIn();
  if (!ctx) return jsonError(401, "Not signed in");
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope");
  const key = url.searchParams.get("key") ?? "";
  if (!isScopeName(scope)) return jsonError(400, "Unknown suggestions scope.");
  const state = await getSuggestionState(ctx.supabase, scope, key, { userId: ctx.user.id });
  return NextResponse.json({ state }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const ctx = await signedIn();
  if (!ctx) return jsonError(401, "Not signed in");
  const body = (await request.json().catch(() => null)) as { scope?: unknown; key?: unknown } | null;
  const scope = body?.scope;
  const key = typeof body?.key === "string" ? body.key.slice(0, 200) : "";
  if (!isScopeName(scope)) return jsonError(400, "Unknown suggestions scope.");
  try {
    const result = await generateSuggestions(ctx.supabase, { id: ctx.user.id, email: ctx.user.email }, scope, key);
    if (!result.ok) return jsonError(result.status, result.error, result.code);
    return NextResponse.json({ state: result.state, reused: result.reused });
  } catch (e) {
    return errorResponse(e, "suggestions");
  }
}
