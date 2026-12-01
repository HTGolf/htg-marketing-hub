/** Shapes shared by the suggestions server code, the API route and the panel. Plain JSON only. */

export type Impact = "high" | "medium" | "low";

export interface Suggestion {
  title: string;
  /** Cites the number or fact it is based on. */
  why: string;
  /** One concrete next step. */
  action: string;
  impact: Impact;
}

/** A saved set, as the browser sees it. */
export interface SavedSuggestions {
  suggestions: Suggestion[];
  /** Set when the model said there was too little data to advise. */
  note: string | null;
  createdAt: string;
  /** "you", a teammate's name, or null when unknown. */
  by: string | null;
}

/**
 * What a page knows without calling the model: the saved set (if any) and whether the data has changed since
 * it was written. `missing` means migration 0005 has not been run.
 */
export type SuggestionState =
  | { status: "missing" }
  | { status: "unavailable"; message: string }
  | { status: "ready"; saved: SavedSuggestions | null; stale: boolean };

/** The POST answer. `reused` is true when a recent identical request was answered from the saved set. */
export type GenerateResult =
  | { ok: true; state: SuggestionState; reused: boolean }
  | { ok: false; status: number; error: string; code?: string };
