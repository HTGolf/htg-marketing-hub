/**
 * The optional in-depth brief on an item: field definitions, validation, the strength indicator and the
 * text the planner sees. Pure, so it is unit tested directly and shared by the form, the server and the
 * assistant.
 */
import { z } from "zod";
import type { Category, ProductLine } from "@/lib/constants";

export const BRIEF_KEYS = [
  "goal",
  "audience",
  "key_message",
  "tone",
  "must_include",
  "must_avoid",
  "placements",
  "format",
  "talent",
  "constraints",
  "notes",
] as const;
export type BriefKey = (typeof BRIEF_KEYS)[number];

export interface Clarification {
  question: string;
  /** Empty when the question was skipped; it is still kept so it is not asked again. */
  answer: string;
}

export type Brief = Partial<Record<BriefKey, string>> & { clarifications?: Clarification[] };

export const BRIEF_FIELD_MAX = 1000;

const fieldText = z.string().trim().max(BRIEF_FIELD_MAX, "Keep each brief field under 1,000 characters");

export const clarificationSchema = z.object({
  question: z.string().trim().min(1).max(500),
  answer: z.string().trim().max(BRIEF_FIELD_MAX),
});

/** Stored shape. Unknown keys are dropped. */
export const briefSchema = z.object({
  goal: fieldText.optional(),
  audience: fieldText.optional(),
  key_message: fieldText.optional(),
  tone: fieldText.optional(),
  must_include: fieldText.optional(),
  must_avoid: fieldText.optional(),
  placements: fieldText.optional(),
  format: fieldText.optional(),
  talent: fieldText.optional(),
  constraints: fieldText.optional(),
  notes: fieldText.optional(),
  clarifications: z.array(clarificationSchema).max(40).optional(),
});

const VIDEO_CATEGORIES = new Set<Category>(["Commercial", "TV ad", "Social ad", "Organic video"]);

export interface BriefFieldDef {
  key: BriefKey;
  label: string;
  placeholder: string;
  /** Wide fields span both columns on desktop. */
  wide?: boolean;
}

/** Field labels and placeholders, adapted a little to the item's category and product line. */
export function briefFields(category: Category, productLine?: ProductLine): BriefFieldDef[] {
  const video = VIDEO_CATEGORIES.has(category);
  const junior = productLine === "Junior Sets";
  const format: Pick<BriefFieldDef, "label" | "placeholder"> = video
    ? { label: "Length", placeholder: "30s hero, a 15s cutdown and 6s bumpers" }
    : category === "Email"
      ? { label: "Format", placeholder: "One hero image, three product blocks, one button" }
      : category === "Search ad"
        ? { label: "Format", placeholder: "Responsive search ad: 15 headlines, 4 descriptions" }
        : { label: "Shot count or format", placeholder: "20 finished stills: 10 product, 10 lifestyle" };
  const placements =
    category === "Email"
      ? "Monthly newsletter to past buyers, plus the abandoned-cart flow"
      : category === "Search ad"
        ? "Google search on wedge and junior club terms"
        : category === "Photo shoot"
          ? "Product pages, Instagram feed and the next email"
          : "Instagram and Facebook Reels, YouTube pre-roll, the product page";
  return [
    {
      key: "goal",
      label: "Goal",
      placeholder: junior
        ? "Get more parents to take the fitting quiz before the spring season"
        : "Sell more 3-wedge sets by showing how the gaps fit together",
      wide: true,
    },
    {
      key: "audience",
      label: "Audience",
      placeholder: junior
        ? "Parents and grandparents of juniors aged 8 to 14 who already play in events"
        : "Serious golfers, single-digit to mid handicap, who practise their short game",
    },
    {
      key: "key_message",
      label: "Key message",
      placeholder: junior ? "Fit by height, strength and skill, not age alone" : "Nobody has the experience Harry does",
    },
    { key: "tone", label: "Tone and feel", placeholder: "Calm, educational, golden-hour light; no hard sell" },
    {
      key: "must_include",
      label: "Must include",
      placeholder: junior ? "Both a boy and a girl, the sizing chart, Take the Fitting Quiz" : "Harry's Tour story, turf close-ups, Find Your Fit",
    },
    { key: "must_avoid", label: "Must avoid", placeholder: "Discount talk, competitor clubs, stock-photo golf" },
    { key: "placements", label: "Where it will run", placeholder: placements },
    { key: "format", ...format },
    {
      key: "talent",
      label: "Talent available",
      placeholder: junior ? "Two juniors from the academy (with parents' consent), one coach" : "Harry for half a day, one low-handicap golfer",
    },
    { key: "constraints", label: "Budget or constraints", placeholder: "Practice area booked 7 to 11am only; one camera operator" },
    { key: "notes", label: "Anything else", placeholder: "A reference ad we liked, a deadline, a launch date", wide: true },
  ];
}

const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;

export type BriefLevel = "Minimal" | "Good" | "In depth";

export interface BriefStrength {
  level: BriefLevel;
  /** Brief fields filled in (clarifications not counted). */
  filled: number;
  total: number;
}

const CORE: BriefKey[] = ["goal", "audience", "key_message"];

/**
 * Minimal: fewer than 3 fields. In depth: 7 or more fields including goal, audience and key message.
 * Good: anything in between.
 */
export function briefStrength(brief: Brief | null | undefined): BriefStrength {
  const count = BRIEF_KEYS.filter((k) => filled(brief?.[k])).length;
  const hasCore = CORE.every((k) => filled(brief?.[k]));
  const level: BriefLevel = count >= 7 && hasCore ? "In depth" : count >= 3 ? "Good" : "Minimal";
  return { level, filled: count, total: BRIEF_KEYS.length };
}

/** Trims every field and drops empty ones. Returns null when nothing is left. */
export function cleanBrief(brief: Brief | null | undefined): Brief | null {
  if (!brief) return null;
  const out: Brief = {};
  for (const k of BRIEF_KEYS) {
    const v = brief[k];
    if (filled(v)) out[k] = (v as string).trim();
  }
  const clar = (brief.clarifications ?? [])
    .map((c) => ({ question: c.question.trim(), answer: c.answer.trim() }))
    .filter((c) => c.question);
  if (clar.length) out.clarifications = clar;
  return Object.keys(out).length ? out : null;
}

/** Reads `brief_<key>` fields from a submitted form. */
export function briefFromForm(form: { get(name: string): unknown }): Brief | null {
  const raw: Brief = {};
  for (const k of BRIEF_KEYS) {
    const v = form.get(`brief_${k}`);
    if (typeof v === "string") raw[k] = v;
  }
  return cleanBrief(raw);
}

/**
 * Merges a partial update into a brief. A key set to null or "" clears that field; keys left out keep
 * their value. Clarifications are only changed by `addClarifications`.
 */
export function mergeBrief(current: Brief | null | undefined, patch: Partial<Record<BriefKey, string | null>>): Brief | null {
  const next: Brief = { ...(current ?? {}) };
  for (const k of BRIEF_KEYS) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (v == null || !v.trim()) delete next[k];
    else next[k] = v.trim();
  }
  return cleanBrief(next);
}

const norm = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ");

/** Adds answered (or skipped) questions; a question asked again replaces the earlier answer. */
export function addClarifications(current: Brief | null | undefined, pairs: Clarification[]): Brief | null {
  const existing = current?.clarifications ?? [];
  const incoming = pairs.filter((p) => p.question.trim());
  const replaced = new Set(incoming.map((p) => norm(p.question)));
  const clarifications = [...existing.filter((c) => !replaced.has(norm(c.question))), ...incoming].slice(-40);
  return cleanBrief({ ...(current ?? {}), clarifications });
}

/** Label used in prompts and read views (the category-neutral one). */
export const BRIEF_LABELS: Record<BriefKey, string> = {
  goal: "Goal",
  audience: "Audience",
  key_message: "Key message",
  tone: "Tone and feel",
  must_include: "Must include",
  must_avoid: "Must avoid",
  placements: "Where it will run",
  format: "Length or format",
  talent: "Talent available",
  constraints: "Budget or constraints",
  notes: "Anything else",
};

/** The brief and clarifications as plain lines for a model prompt. */
export function formatBriefForPrompt(brief: Brief | null | undefined): string {
  const lines: string[] = [];
  const fields = BRIEF_KEYS.filter((k) => filled(brief?.[k]));
  if (fields.length) {
    lines.push("BRIEF FROM THE TEAM");
    for (const k of fields) lines.push(`${BRIEF_LABELS[k]}: ${(brief![k] as string).trim()}`);
  } else {
    lines.push("BRIEF FROM THE TEAM: (none given beyond the idea)");
  }
  const clar = brief?.clarifications ?? [];
  const answered = clar.filter((c) => c.answer.trim());
  const skipped = clar.filter((c) => !c.answer.trim());
  if (answered.length) {
    lines.push("", "CLARIFICATIONS (questions the team already answered)");
    for (const c of answered) lines.push(`Q: ${c.question}`, `A: ${c.answer}`);
  }
  if (skipped.length) {
    lines.push("", "QUESTIONS ALREADY ASKED THAT THE TEAM CHOSE TO SKIP (use your judgement; do not ask again)");
    for (const c of skipped) lines.push(`- ${c.question}`);
  }
  return lines.join("\n");
}
