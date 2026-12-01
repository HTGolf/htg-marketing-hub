/** Scope names, kept apart from the scopes themselves so pure code (tool schemas, the panel) can import them. */
export const SCOPE_NAMES = ["home", "item", "calendar", "seo"] as const;
export type ScopeName = (typeof SCOPE_NAMES)[number];

export function isScopeName(v: unknown): v is ScopeName {
  return typeof v === "string" && (SCOPE_NAMES as readonly string[]).includes(v);
}

export const SUGGESTIONS_SETUP_MESSAGE = "AI suggestions aren't set up yet. Run migration 0005 in Supabase.";
