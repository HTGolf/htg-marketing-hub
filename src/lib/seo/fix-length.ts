/**
 * Live length guidance for the Fix panel. Pure, so it is unit tested.
 *
 * Google sets no maximum for titles or meta descriptions: both are "truncated in Google Search results as needed,
 * typically to fit the device width" (developers.google.com/search/docs/appearance/title-link and /snippet,
 * checked 2026-12-01). The ranges below are the usual working targets for what shows in full, not Google rules:
 * titles about 50 to 60 characters, descriptions about 120 to 160. For alt text Google asks for "useful,
 * information-rich content" and warns against keyword stuffing, with no length limit
 * (developers.google.com/search/docs/appearance/google-images); the 125 character ceiling is the common
 * screen-reader convention.
 */
import type { FixField } from "./fix-targets";

export interface LengthRule {
  /** Inside [idealMin, idealMax] is "good". */
  idealMin: number;
  idealMax: number;
  /** Above this the value is refused (far beyond anything useful). */
  hardMax: number;
  unit: string;
}

export const LENGTH_RULES: Record<FixField, LengthRule> = {
  seo_title: { idealMin: 50, idealMax: 60, hardMax: 255, unit: "characters" },
  seo_description: { idealMin: 120, idealMax: 160, hardMax: 320, unit: "characters" },
  image_alt: { idealMin: 5, idealMax: 125, hardMax: 512, unit: "characters" },
};

export type LengthStatus = "empty" | "short" | "good" | "long" | "too_long";

export interface LengthGuide {
  status: LengthStatus;
  count: number;
  message: string;
}

/** Characters as people count them (emoji and accented letters count once). */
export function charCount(text: string): number {
  return [...text.trim()].length;
}

export function lengthGuide(field: FixField, text: string): LengthGuide {
  const rule = LENGTH_RULES[field];
  const count = charCount(text);
  const target = `${rule.idealMin} to ${rule.idealMax}`;
  if (count === 0) {
    const empty =
      field === "image_alt"
        ? "Empty: screen readers and Google Images get nothing. Leave it empty only for purely decorative images."
        : "Empty: Shopify falls back to the page's own title or text.";
    return { status: "empty", count, message: empty };
  }
  if (count > rule.hardMax) return { status: "too_long", count, message: `Too long to save: at most ${rule.hardMax} ${rule.unit}.` };
  if (field === "image_alt") {
    if (count < rule.idealMin) return { status: "short", count, message: "Very short: say what the image shows." };
    if (count > rule.idealMax) return { status: "long", count, message: `Long: screen readers read it all. Aim for under ${rule.idealMax}.` };
    return { status: "good", count, message: "Good: a short, plain description of the image." };
  }
  const what = field === "seo_title" ? "Google shows about 50 to 60 characters of a title" : "Google usually shows about 120 to 160 characters";
  if (count < rule.idealMin) return { status: "short", count, message: `Short: room for more detail. Aim for ${target}.` };
  if (count > rule.idealMax) return { status: "long", count, message: `Long: may be cut off. ${what}.` };
  return { status: "good", count, message: `Good length (${target}).` };
}

/** Normalises a value before it is compared or saved: trimmed, single spaces, no line breaks. */
export function cleanValue(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
