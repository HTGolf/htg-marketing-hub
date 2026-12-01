/** Structured-output schema for suggestions and the clean-up applied to what comes back. Pure. */
import { z } from "zod";
import type { Impact, Suggestion } from "./types";

export const MIN_SUGGESTIONS = 3;
export const MAX_SUGGESTIONS = 5;

export const suggestionsSchema = z.object({
  enough_data: z.boolean(),
  /** One or two sentences when there is too little data to advise; otherwise empty. */
  note: z.string(),
  suggestions: z.array(
    z.object({
      title: z.string(),
      why: z.string(),
      action: z.string(),
      impact: z.enum(["high", "medium", "low"]),
    }),
  ),
});
export type SuggestionsOutput = z.infer<typeof suggestionsSchema>;

const clip = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const IMPACT_ORDER: Record<Impact, number> = { high: 0, medium: 1, low: 2 };

/**
 * Up to 5 complete suggestions (title, why and action all present), titles unique, trimmed to sensible lengths,
 * highest impact first (the model's order within each level is kept). The note is kept only when the model
 * said there is too little data, or when nothing usable came back.
 */
export function normalizeSuggestions(out: SuggestionsOutput): { suggestions: Suggestion[]; note: string | null } {
  const seen = new Set<string>();
  const list: Suggestion[] = [];
  for (const s of out.suggestions) {
    const title = clip(s.title, 90);
    const why = clip(s.why, 400);
    const action = clip(s.action, 300);
    const key = title.toLowerCase();
    if (!title || !why || !action || seen.has(key)) continue;
    seen.add(key);
    list.push({ title, why, action, impact: s.impact });
  }
  const suggestions = list
    .map((s, i) => ({ s, i }))
    .sort((a, b) => IMPACT_ORDER[a.s.impact] - IMPACT_ORDER[b.s.impact] || a.i - b.i)
    .map(({ s }) => s)
    .slice(0, MAX_SUGGESTIONS);
  const rawNote = clip(out.note ?? "", 600);
  let note: string | null = !out.enough_data && rawNote ? rawNote : null;
  if (!suggestions.length && !note) note = "There isn't enough to go on yet for useful suggestions.";
  return { suggestions, note };
}

/** Rows read back from the database are checked again before they reach a page. */
const storedSchema = z.array(
  z.object({ title: z.string(), why: z.string(), action: z.string(), impact: z.enum(["high", "medium", "low"]) }),
);
export function readStoredSuggestions(value: unknown): Suggestion[] {
  const parsed = storedSchema.safeParse(value);
  return parsed.success ? parsed.data.slice(0, MAX_SUGGESTIONS) : [];
}
