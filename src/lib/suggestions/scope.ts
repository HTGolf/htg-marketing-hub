import type { ServerSupabase } from "@/lib/supabase/server";

/** What a scope hands the framework for one key. */
export interface ScopeInput {
  /** Compact, deterministic summary. It is hashed (to tell when data changed) and sent to the model as JSON. */
  summary: Record<string, unknown>;
  /** When set, there is nothing to work from: this note is saved and the model is not called. */
  skipModelNote?: string | null;
  /** ai_usage.item_id for the call. */
  itemId?: string | null;
}

/**
 * One kind of thing suggestions can be about. Adding a scope (SEO, Instagram, …) is one file that exports one
 * of these, plus a line in ./registry.
 */
export interface SuggestionScope {
  /** A few words for the prompt and the assistant: "Home sales and ads performance". */
  about: string;
  /** Scope-specific guidance added to the shared role. */
  guidance: string;
  /** A checked, canonical key, or null when the key can't be used. */
  normalizeKey(key: string): string | null;
  /** The input for a key, or null when the thing it is about doesn't exist. Reads only, never calls a model. */
  buildInput(supabase: ServerSupabase, key: string): Promise<ScopeInput | null>;
}
