/**
 * "Design it with AI": Claude lays out whole slides in the Harry Taylor Golf look. The structured-output schema it
 * fills (flat layers, every field required, sizes in pixels on the 1080-wide slide) and the clean-up that turns its
 * answer into valid designs. Pure, so it is unit tested; the call itself is in ai-design-run.ts.
 */
import { z } from "zod";
import {
  BRAND_COLORS,
  DEFAULT_PHOTO_STYLE,
  DESIGN_FONTS,
  FONT_KEYS,
  MAX_LAYERS,
  THEMES,
  clampWeight,
  imageLayer,
  parseDesign,
  shapeLayer,
  textLayer,
  type Design,
  type FontKey,
  type Layer,
} from "./design";
import { OUTPUT_SIZE } from "./rules";
import type { CropRatio } from "./types";

export const AI_DESIGN_OPTIONS = 3;
const MAX_AI_LAYERS = 14;

const aiLayerSchema = z.object({
  type: z.enum(["photo", "text", "shape"]),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  text: z.string(),
  role: z.enum(["headline", "sub", "tag", "body", "footer"]),
  font: z.enum(FONT_KEYS as [FontKey, ...FontKey[]]),
  weight: z.number(),
  size_px: z.number(),
  color: z.string(),
  align: z.enum(["left", "center", "right"]),
  uppercase: z.boolean(),
  letter_spacing_em: z.number(),
  line_height: z.number(),
  tag_color: z.string(),
  tag_filled: z.boolean(),
  shape: z.enum(["rect", "ellipse", "fade-up", "fade-down", "line"]),
  opacity: z.number(),
  corner_radius_px: z.number(),
});

export const aiDesignSchema = z.object({
  slides: z.array(
    z.object({
      name: z.string(),
      why: z.string(),
      background: z.string(),
      photo_prompt: z.string(),
      layers: z.array(aiLayerSchema),
    }),
  ),
});
export type AiDesignOutput = z.infer<typeof aiDesignSchema>;

export interface AiDesignOption {
  name: string;
  why: string;
  design: Design;
  /** What a generated photo for its frames should show ("" when it has no photo). */
  photoPrompt: string;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const hex = (v: string, fallback: string) => {
  const s = v.trim();
  if (HEX.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
  return fallback;
};
const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
const tidy = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** Turns Claude's slides into valid designs for this post's ratio, dropping anything unusable. */
export function normalizeAiDesigns(out: AiDesignOutput, ratio: CropRatio): AiDesignOption[] {
  const { width: W, height: H } = OUTPUT_SIZE[ratio];
  const options: AiDesignOption[] = [];
  for (const s of out.slides.slice(0, AI_DESIGN_OPTIONS)) {
    const background = hex(s.background, "#0A0A0A");
    const layers: Layer[] = [];
    for (const a of s.layers.slice(0, Math.min(MAX_AI_LAYERS, MAX_LAYERS))) {
      const box = {
        x: clamp(a.x / W, -0.5, 1.2),
        y: clamp(a.y / H, -0.5, 1.2),
        w: clamp(a.w / W, 0.002, 1.5),
        h: clamp(a.h / H, 0.002, 1.5),
      };
      if (a.type === "photo") {
        layers.push(imageLayer(box, { radius: clamp(a.corner_radius_px / W, 0, 0.2) }));
      } else if (a.type === "shape") {
        layers.push(
          shapeLayer(a.shape === "line" ? { ...box, h: Math.max(box.h, 0.002) } : box, {
            kind: a.shape,
            color: hex(a.color, "#0A0A0A"),
            opacity: clamp(a.opacity, 0, 1),
            radius: clamp(a.corner_radius_px / W, 0, 0.2),
          }),
        );
      } else {
        const text = a.text.replace(/\r/g, "").trim().slice(0, 600);
        if (!text) continue;
        const tag = hex(a.tag_color, "");
        layers.push(
          textLayer({
            text,
            box,
            role: a.role,
            font: a.font,
            weight: clampWeight(a.font, a.weight),
            size: clamp(a.size_px / W, 0.012, 0.35),
            color: hex(a.color, "#FFFFFF"),
            align: a.align,
            uppercase: a.uppercase,
            tracking: clamp(a.letter_spacing_em, -0.08, 0.4),
            lineHeight: clamp(a.line_height, 0.85, 2),
            pill: tag ? { color: tag, outline: !a.tag_filled, radius: 0.15, pad: 1 } : null,
          }),
        );
      }
    }
    const design = parseDesign({ v: 1, layout: "ai", background, layers, photoStyle: DEFAULT_PHOTO_STYLE });
    if (!design || !design.layers.length) continue;
    options.push({
      name: tidy(s.name, 60) || `Option ${options.length + 1}`,
      why: tidy(s.why, 240),
      design,
      photoPrompt: design.layers.some((l) => l.type === "image") ? tidy(s.photo_prompt, 400) : "",
    });
  }
  return options;
}

/** The brand kit as Claude reads it. */
export function brandKitText(ratio: CropRatio): string {
  const { width, height } = OUTPUT_SIZE[ratio];
  const fonts = FONT_KEYS.map((k) => `- ${k}: ${DESIGN_FONTS[k].label}, weights ${DESIGN_FONTS[k].weights.join("-")}`).join("\n");
  const colors = BRAND_COLORS.map((c) => `- ${c.name} ${c.hex}`).join("\n");
  const themes = THEMES.map((t) => `- ${t.name}: background ${t.background}, headline ${t.heading}, text ${t.text}, accent ${t.accent}`).join("\n");
  return `SLIDE: ${width} x ${height} px (Instagram ${ratio}). Coordinates are pixels from the top-left. Keep everything important at least 70 px from the edges.

FONTS (use the key)
${fonts}

COLOURS
${colors}

THEMES (proven combinations)
${themes}

THE WEBSITE LOOK (harrytaylorgolf.com) - the default
- Headlines: font "display", weight 700, uppercase, letter_spacing_em -0.02, line_height 0.95-1.0, big (80-140 px).
- Small labels and tags: font "mono", weight 500, uppercase, letter_spacing_em 0.12, 20-26 px. A tag is a label with tag_color set (HTG red #BC133E filled is the website's style).
- Body and subheadings: font "sans" (Inter), weight 400-500, 32-40 px, line_height 1.3, in a softer colour than the headline.
- Surfaces: ink #0A0A0A, paper #F4F2EE, HTG red #BC133E, royal blue #083F97. Square-ish corners (4 px), thin red rules, lots of space.
- Footer: "HARRY TAYLOR GOLF" in mono, 20-22 px, letter_spacing_em 0.18.
- Over a photo, add a "fade-up" or "fade-down" shape in the background colour behind the text so it stays readable.
The launch carousel look (serif "serif" headlines on fairway green #1F3D2B with sand #E6D9B8 outline tags) is the alternative.`;
}

export const SLIDE_DESIGNER_ROLE = `You are the art director for Harry Taylor Golf's Instagram. You design single Instagram slides with layers: photos (frames the team fills with their own photos), text and shapes. Layers draw in order, so the first is at the back.

Design ${AI_DESIGN_OPTIONS} clearly different options for the slide described. Make each on-brand and polished: strong hierarchy, one clear headline (short, punchy, 2-7 words), generous margins, aligned left edges, nothing overlapping by accident, text never running off the slide. Text wraps inside its box width; set h to roughly lines x size_px x line_height. Use real words from the brief, never lorem ipsum. Follow the brand vision: education before promotion, credible, never hypey.

Every layer has every field. Fields that don't apply to a layer's type still need a value: use "" for text, tag_color and colours that don't matter, 0 for numbers that don't matter, "body" for role, "sans" for font, "left" for align, false for booleans and "rect" for shape.
- photo: x, y, w, h, corner_radius_px. Use the number of photo frames asked for (0 means none).
- text: text, role, font, weight, size_px, color, align, uppercase, letter_spacing_em, line_height, tag_color ("" for no tag) and tag_filled.
- shape: shape, color, opacity (0-1), corner_radius_px. A "line" is a thin rule (h 2-4 px).
photo_prompt: when the option has photo frames, one sentence describing the photo that would suit it (subject, setting, light; no text in the photo). Otherwise "".
why: one short sentence on why the option works.`;
