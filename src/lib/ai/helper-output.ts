/** Structured-output schemas for the helper calls and the clean-up applied to what comes back. Pure. */
import { z } from "zod";
import type { Brief } from "@/lib/brief";

export const intakeSchema = z.object({
  ready: z.boolean(),
  questions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      why: z.string(),
      suggestions: z.array(z.string()),
    }),
  ),
});
export type IntakeOutput = z.infer<typeof intakeSchema>;

export interface IntakeQuestion {
  id: string;
  question: string;
  why: string;
  suggestions: string[];
}
export interface IntakeResult {
  ready: boolean;
  questions: IntakeQuestion[];
}

export const MAX_INTAKE_QUESTIONS = 4;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * At most 4 non-empty questions, none already asked, unique ids, up to 4 short suggestions each.
 * `ready` is true whenever no questions are left.
 */
export function normalizeIntake(out: IntakeOutput, brief: Brief | null | undefined): IntakeResult {
  // "Ready" wins: the model judged the plan can go ahead, so nothing is asked.
  if (out.ready) return { ready: true, questions: [] };
  const asked = new Set((brief?.clarifications ?? []).map((c) => norm(c.question)));
  const seenIds = new Set<string>();
  const questions: IntakeQuestion[] = [];
  for (const q of out.questions) {
    const question = q.question.trim();
    if (!question || asked.has(norm(question))) continue;
    let id = q.id.trim().replace(/[^a-z0-9_]+/gi, "_").toLowerCase() || `q${questions.length + 1}`;
    while (seenIds.has(id)) id = `${id}_${questions.length + 1}`;
    seenIds.add(id);
    const suggestions = [...new Set(q.suggestions.map((s) => s.trim()).filter((s) => s && s.length <= 80))].slice(0, 4);
    questions.push({ id, question: question.slice(0, 300), why: q.why.trim().slice(0, 300), suggestions });
    if (questions.length === MAX_INTAKE_QUESTIONS) break;
  }
  return { ready: questions.length === 0, questions };
}

export const searchQueriesSchema = z.object({ queries: z.array(z.string()) });

/** Six (or fewer) unique, short, operator-free queries. */
export function normalizeQueries(queries: string[], max = 6): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of queries) {
    const q = raw
      .replace(/["“”]/g, "")
      .replace(/\b(site|inurl|intitle|filetype):\S*/gi, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100);
    if (!q || seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    out.push(q);
    if (out.length === max) break;
  }
  return out;
}

export const imagePromptSchema = z.object({ prompt: z.string() });

export const MAX_IMAGE_PROMPT = 1200;
