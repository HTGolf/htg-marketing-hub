/**
 * Saved "How to improve" suggestions. Pages only read: getSuggestionState returns the saved set and whether
 * the data changed since it was written, and never calls a model. generateSuggestions runs only when someone
 * presses Get or Refresh (the POST route), goes through the spend cap and ai_usage like every other call, and
 * answers from the saved set when the same request came in moments ago.
 */
import { HELPER_MODEL } from "@/lib/ai/helpers";
import { MODELS } from "@/lib/ai/models";
import { AI_NOT_CONNECTED_MESSAGE, AiConfigError, isAiConfigured, runStructuredWithUsage } from "@/lib/ai/run";
import type { ServerSupabase } from "@/lib/supabase/server";
import { hashInput, isStale, shouldReuse } from "./hash";
import { SUGGESTIONS_SETUP_MESSAGE, type ScopeName } from "./names";
import { normalizeSuggestions, readStoredSuggestions, suggestionsSchema } from "./output";
import { SUGGESTIONS_ROLE } from "./prompt";
import { SCOPES } from "./registry";
import type { ScopeInput, SuggestionScope } from "./scope";
import type { GenerateResult, SavedSuggestions, SuggestionState } from "./types";

export { SUGGESTIONS_SETUP_MESSAGE };
export const SUGGESTIONS_AGENT = "suggestions";

const COLUMNS = "id,scope,scope_key,input_hash,suggestions,note,model,usage_id,created_by,created_by_name,created_at";

export interface SuggestionRow {
  id: string;
  scope: string;
  scope_key: string;
  input_hash: string;
  suggestions: unknown;
  note: string | null;
  model: string;
  usage_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
}

/** PostgREST says this when migration 0005 has not been run. */
export function isMissingSuggestionsTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01" || /ai_suggestions/.test(error.message ?? "");
}

type RowResult = { ok: true; row: SuggestionRow | null } | { ok: false; missing: boolean };

export async function readSuggestionRow(supabase: ServerSupabase, scope: ScopeName, key: string): Promise<RowResult> {
  try {
    const { data, error } = await supabase.from("ai_suggestions").select(COLUMNS).eq("scope", scope).eq("scope_key", key).maybeSingle<SuggestionRow>();
    if (error) return { ok: false, missing: isMissingSuggestionsTable(error) };
    return { ok: true, row: data ?? null };
  } catch {
    return { ok: false, missing: false };
  }
}

/** All saved sets for a scope, newest first (for the assistant). */
export async function listSuggestionRows(
  supabase: ServerSupabase,
  scope: ScopeName,
  limit = 10,
): Promise<{ ok: true; rows: SuggestionRow[] } | { ok: false; missing: boolean }> {
  const { data, error } = await supabase.from("ai_suggestions").select(COLUMNS).eq("scope", scope).order("created_at", { ascending: false }).limit(limit);
  if (error) return { ok: false, missing: isMissingSuggestionsTable(error) };
  return { ok: true, rows: (data ?? []) as SuggestionRow[] };
}

export function toSaved(row: SuggestionRow, userId: string | null): SavedSuggestions {
  return {
    suggestions: readStoredSuggestions(row.suggestions),
    note: row.note,
    createdAt: row.created_at,
    by: userId && row.created_by === userId ? "you" : (row.created_by_name ?? null),
  };
}

/** "sam" from "sam@example.com", for "Updated … by sam". */
export function displayName(email: string | null | undefined): string | null {
  const name = (email ?? "").split("@")[0]?.trim();
  return name ? name.slice(0, 120) : null;
}

/**
 * The panel's state for a page load. Reads the saved row; builds the input (reads only) just to compare
 * hashes when there is a saved set. Never calls a model. Pass `input` when the page already has it.
 */
export async function getSuggestionState(
  supabase: ServerSupabase,
  scopeName: ScopeName,
  rawKey: string,
  opts: { userId: string | null; input?: ScopeInput | null },
): Promise<SuggestionState> {
  const scope = SCOPES[scopeName];
  const key = scope.normalizeKey(rawKey);
  if (!key) return { status: "unavailable", message: "Suggestions aren't available here." };
  const read = await readSuggestionRow(supabase, scopeName, key);
  if (!read.ok) return read.missing ? { status: "missing" } : { status: "unavailable", message: "Couldn't load the saved suggestions." };
  if (!read.row) return { status: "ready", saved: null, stale: false };
  const input = opts.input !== undefined ? opts.input : await scope.buildInput(supabase, key).catch(() => null);
  return {
    status: "ready",
    saved: toSaved(read.row, opts.userId),
    stale: input ? isStale(read.row, hashInput(input.summary)) : false,
  };
}

function userMessage(scope: SuggestionScope, input: ScopeInput): string {
  return [
    `Suggest how to improve ${scope.about}.`,
    scope.guidance,
    "",
    "SUMMARY (JSON, the only facts you may use)",
    JSON.stringify(input.summary),
  ].join("\n");
}

/**
 * Writes fresh suggestions for one scope and key, on request only. Answers from the saved set when the same
 * input was written under a minute ago (or anything a few seconds ago). Throws the AI layer's errors
 * (spend cap, not connected, API failures) for the route to turn into plain messages.
 */
export async function generateSuggestions(
  supabase: ServerSupabase,
  user: { id: string; email?: string | null },
  scopeName: ScopeName,
  rawKey: string,
  now: number = Date.now(),
): Promise<GenerateResult> {
  const scope = SCOPES[scopeName];
  const key = scope.normalizeKey(rawKey);
  if (!key) return { ok: false, status: 400, error: "Suggestions aren't available for that." };
  const read = await readSuggestionRow(supabase, scopeName, key);
  if (!read.ok) {
    return read.missing
      ? { ok: false, status: 503, error: SUGGESTIONS_SETUP_MESSAGE, code: "setup" }
      : { ok: false, status: 500, error: "Couldn't load the saved suggestions. Please try again." };
  }
  const input = await scope.buildInput(supabase, key);
  if (!input) return { ok: false, status: 404, error: "That no longer exists." };
  const hash = hashInput(input.summary);

  if (read.row && shouldReuse(read.row, hash, now)) {
    return { ok: true, reused: true, state: { status: "ready", saved: toSaved(read.row, user.id), stale: isStale(read.row, hash) } };
  }

  let suggestions: SavedSuggestions["suggestions"] = [];
  let note: string | null;
  let model = "none";
  let usageId: string | null = null;
  if (input.skipModelNote) {
    note = input.skipModelNote;
  } else {
    if (!isAiConfigured()) throw new AiConfigError(AI_NOT_CONNECTED_MESSAGE);
    const out = await runStructuredWithUsage({
      supabase,
      itemId: input.itemId ?? null,
      agent: SUGGESTIONS_AGENT,
      model: HELPER_MODEL,
      system: SUGGESTIONS_ROLE,
      user: userMessage(scope, input),
      schema: suggestionsSchema,
      maxTokens: 4000,
    });
    ({ suggestions, note } = normalizeSuggestions(out.data));
    model = MODELS[HELPER_MODEL].id;
    usageId = out.usageId;
  }

  const { data, error } = await supabase
    .from("ai_suggestions")
    .upsert(
      {
        scope: scopeName,
        scope_key: key,
        input_hash: hash,
        suggestions,
        note,
        model,
        usage_id: usageId,
        created_by: user.id,
        created_by_name: displayName(user.email),
        created_at: new Date(now).toISOString(),
      },
      { onConflict: "scope,scope_key" },
    )
    .select(COLUMNS)
    .single<SuggestionRow>();
  if (error || !data) {
    if (isMissingSuggestionsTable(error)) return { ok: false, status: 503, error: SUGGESTIONS_SETUP_MESSAGE, code: "setup" };
    console.error("[suggestions] save failed", error?.code ?? "no row");
    return { ok: false, status: 500, error: "The suggestions were written but couldn't be saved. Please try again." };
  }
  return { ok: true, reused: false, state: { status: "ready", saved: toSaved(data, user.id), stale: false } };
}
