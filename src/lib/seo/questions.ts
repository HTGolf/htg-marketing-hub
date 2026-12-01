/** Tracked AI-search questions: shared constants and row shapes (safe for the browser). */

export const AI_ENGINES = ["ChatGPT", "Google AI Overviews", "Gemini", "Perplexity", "Claude", "Copilot", "Other"] as const;

export interface QuestionRow {
  id: string;
  question: string;
  created_at: string;
}
export interface QuestionResultRow {
  id: string;
  question_id: string;
  checked_on: string;
  engine: (typeof AI_ENGINES)[number];
  mentioned: boolean;
  notes: string;
  created_at: string;
}
