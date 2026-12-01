import { z } from "zod";
import { briefSchema } from "@/lib/brief";
import { CATEGORIES, PRODUCT_LINES } from "@/lib/constants";

const text = z.string();

export const conceptSchema = z.object({
  hook: text,
  story: text,
  key_message: text,
  proof: text,
  call_to_action: text,
  tone_notes: text,
});

export const locationSchema = z.object({
  name: text,
  why_it_fits: text,
  what_to_shoot: text,
  check_before_booking: text,
});

/** Model output must be exactly 3 locations. */
export const locationsSchema = z.array(locationSchema).length(3);
/** Hand edits may add/remove rows. */
export const locationsEditSchema = z.array(locationSchema);

export const shotSchema = z.object({
  number: z.number().int().positive(),
  scene: text,
  framing: text,
  action: text,
  talent: text,
  product: text,
  props: text,
  est_minutes: z.number().nonnegative(),
  priority: z.enum(["must", "nice"]),
});

export const shotListSchema = z.array(shotSchema).min(1);
export const shotListEditSchema = z.array(shotSchema);

export const brandCheckSchema = z.object({
  verdict: z.enum(["pass", "flag"]),
  notes: z.array(z.object({ rule: text, issue: text, suggestion: text })),
});

export const SECTION_KEYS = ["concept", "locations", "shot_list"] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export const sectionKeySchema = z.enum(SECTION_KEYS);

export type Concept = z.infer<typeof conceptSchema>;
export type Location = z.infer<typeof locationSchema>;
export type Shot = z.infer<typeof shotSchema>;
export type BrandCheck = z.infer<typeof brandCheckSchema>;

/** Strict schema for what the Creative Director may return for the requested sections. */
export function creativeOutputSchema(sections: readonly SectionKey[]) {
  const shape: Record<string, z.ZodType> = {};
  if (sections.includes("concept")) shape.concept = conceptSchema;
  if (sections.includes("locations")) shape.locations = locationsSchema;
  if (sections.includes("shot_list")) shape.shot_list = shotListSchema;
  return z.object(shape);
}

export const SECTION_EDIT_SCHEMAS = {
  concept: conceptSchema,
  locations: locationsEditSchema,
  shot_list: shotListEditSchema,
  brand_check: brandCheckSchema,
} as const;

export type EditableSection = keyof typeof SECTION_EDIT_SCHEMAS;

export const newItemSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  category: z.enum(CATEGORIES),
  product_line: z.enum(PRODUCT_LINES),
  idea: z.string().trim().default(""),
  shoot_date: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null)),
  shoot_location: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null)),
  deliverables: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null)),
  brief: briefSchema.nullable().optional(),
});
