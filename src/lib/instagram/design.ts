/**
 * The slide designer's document model: a background colour and layers (photos, text, shapes) placed in fractions of
 * the slide, so one design renders at any of the three post ratios. Brand fonts and colours, the built-in layouts,
 * and the pure maths the canvas renderer and the server share. No DOM and no network, so it is unit tested.
 */
import { z } from "zod";
import type { CropRatio } from "./types";

// ---------------------------------------------------------------- brand kit

/**
 * Fonts. The first three are harrytaylorgolf.com's own (its theme sets --htg-font-display, --htg-font-body and
 * --htg-font-mono to Space Grotesk, Inter and JetBrains Mono); the last two are extras from the launch carousel.
 * The family names are the @fontsource-variable packages the editor loads, and `weights` is each one's range.
 */
export const DESIGN_FONTS = {
  display: { label: "Space Grotesk (website headlines)", family: '"Space Grotesk Variable", "Space Grotesk", Arial, sans-serif', weights: [300, 700], website: true },
  sans: { label: "Inter (website body)", family: '"Inter Variable", Inter, "Helvetica Neue", Arial, sans-serif', weights: [100, 900], website: true },
  mono: { label: "JetBrains Mono (website labels)", family: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace', weights: [100, 800], website: true },
  serif: { label: "Fraunces (serif, launch carousel)", family: '"Fraunces Variable", Georgia, serif', weights: [100, 900], website: false },
  condensed: { label: "Oswald (condensed)", family: '"Oswald Variable", "Arial Narrow", sans-serif', weights: [200, 700], website: false },
} as const;
export type FontKey = keyof typeof DESIGN_FONTS;
export const FONT_KEYS = Object.keys(DESIGN_FONTS) as FontKey[];

/** Keeps a weight inside what the font has. */
export function clampWeight(font: FontKey, weight: number): number {
  const [lo, hi] = DESIGN_FONTS[font].weights;
  return Math.round(Math.min(hi, Math.max(lo, weight)) / 50) * 50;
}

/**
 * Harry Taylor Golf colours. The first eight are the website's theme tokens (--htg-red, --htg-ink, --htg-paper…);
 * the greens and sand come from the launch carousel.
 */
export const BRAND_COLORS = [
  { name: "HTG red", hex: "#BC133E" },
  { name: "Red, dark", hex: "#9A0E32" },
  { name: "Ink", hex: "#0A0A0A" },
  { name: "Paper", hex: "#F4F2EE" },
  { name: "White", hex: "#FFFFFF" },
  { name: "Stone", hex: "#B9B6B0" },
  { name: "Warm grey", hex: "#6F6B63" },
  { name: "Royal blue", hex: "#083F97" },
  { name: "Navy", hex: "#0C1B33" },
  { name: "Amber", hex: "#FFB800" },
  { name: "Fairway green", hex: "#1F3D2B" },
  { name: "Deep green", hex: "#0F2418" },
  { name: "Sand", hex: "#E6D9B8" },
] as const;

/** Whole-slide colour themes, from the website's surfaces (ink, paper, red, navy) plus the carousel's green. */
export const THEMES = [
  { key: "ink", name: "Ink", background: "#0A0A0A", heading: "#F4F2EE", text: "#B9B6B0", accent: "#BC133E" },
  { key: "paper", name: "Paper", background: "#F4F2EE", heading: "#0A0A0A", text: "#3B3934", accent: "#BC133E" },
  { key: "white", name: "White", background: "#FFFFFF", heading: "#0A0A0A", text: "#3B3934", accent: "#BC133E" },
  { key: "red", name: "Red", background: "#BC133E", heading: "#FFFFFF", text: "#FFFFFF", accent: "#0A0A0A" },
  { key: "navy", name: "Royal blue", background: "#083F97", heading: "#F4F2EE", text: "#B9B6B0", accent: "#FFB800" },
  { key: "green", name: "Fairway", background: "#1F3D2B", heading: "#FFFFFF", text: "#F4EFE3", accent: "#E6D9B8" },
] as const;
export type ThemeKey = (typeof THEMES)[number]["key"];

/** What generated photos should look like unless the template says otherwise. */
export const DEFAULT_PHOTO_STYLE =
  "Premium golf photography, natural light, rich deep greens, shallow depth of field, close-up product detail, authentic real golf course setting, clean and uncluttered, no text, no logos";

// ---------------------------------------------------------------- document

const HEX = /^#[0-9a-fA-F]{6}$/;
const unit = z.number().min(-1).max(2);
const box = z.object({ x: unit, y: unit, w: z.number().min(0.001).max(2), h: z.number().min(0.001).max(2) });
export type Box = z.infer<typeof box>;

/** Image files a design may point at: this post's design assets, or a saved template's. */
export const DESIGN_PATH_RE =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/assets|templates\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp)$/;

const imageSrc = z.object({
  path: z.string().regex(DESIGN_PATH_RE),
  width: z.number().int().positive().max(20000),
  height: z.number().int().positive().max(20000),
});
export type ImageSrc = z.infer<typeof imageSrc>;

const imageLayerSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.literal("image"),
  box,
  src: imageSrc.nullable(),
  /** 1 = the photo just covers its frame; larger zooms in. */
  zoom: z.number().min(1).max(5),
  /** The point of the photo kept in the middle of the frame, as fractions of the photo. */
  fx: z.number().min(0).max(1),
  fy: z.number().min(0).max(1),
  /** Corner radius as a fraction of the slide width. */
  radius: z.number().min(0).max(0.5).default(0),
  /** A colour wash over the photo (for legible text). */
  tint: z.object({ color: z.string().regex(HEX), opacity: z.number().min(0).max(1) }).nullable().default(null),
  /** Photo adjustments: 1 is unchanged for brightness, contrast and saturation; blur in fractions of the slide width. */
  adjust: z
    .object({
      brightness: z.number().min(0).max(2),
      contrast: z.number().min(0).max(2),
      saturation: z.number().min(0).max(2),
      blur: z.number().min(0).max(0.05),
      grayscale: z.boolean(),
    })
    .default({ brightness: 1, contrast: 1, saturation: 1, blur: 0, grayscale: false }),
  flipX: z.boolean().default(false),
  opacity: z.number().min(0).max(1).default(1),
  /** Degrees, clockwise, around the layer's centre. */
  rotation: z.number().min(-180).max(180).default(0),
  /** A border around the frame. Width in fractions of the slide width. */
  stroke: z.object({ color: z.string().regex(HEX), width: z.number().min(0).max(0.05) }).nullable().default(null),
});

const textLayerSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.literal("text"),
  /** Top-left and width; the height follows the text (h is the last measured height, used for selection). */
  box,
  text: z.string().max(600),
  /** headline, sub, tag, body, footer: lets text carry over when the layout changes. */
  role: z.enum(["headline", "sub", "tag", "body", "footer"]).default("body"),
  font: z.enum(FONT_KEYS as [FontKey, ...FontKey[]]),
  weight: z.number().int().min(100).max(900),
  /** Font size as a fraction of the slide width. */
  size: z.number().min(0.01).max(0.4),
  color: z.string().regex(HEX),
  align: z.enum(["left", "center", "right"]),
  uppercase: z.boolean().default(false),
  /** Letter spacing in em. */
  tracking: z.number().min(-0.1).max(0.5).default(0),
  lineHeight: z.number().min(0.8).max(2.5).default(1.12),
  italic: z.boolean().default(false),
  /** A label behind the text, like the "Pre-order" tags. Radius: 0 square to 1 fully round. Pad scales the padding. */
  pill: z
    .object({ color: z.string().regex(HEX), outline: z.boolean(), radius: z.number().min(0).max(1).default(1), pad: z.number().min(0).max(3).default(1) })
    .nullable()
    .default(null),
  underline: z.boolean().default(false),
  opacity: z.number().min(0).max(1).default(1),
  rotation: z.number().min(-180).max(180).default(0),
  /** Drop shadow: blur and offsets in fractions of the slide width. */
  shadow: z
    .object({ color: z.string().regex(HEX), opacity: z.number().min(0).max(1), blur: z.number().min(0).max(0.1), x: z.number().min(-0.05).max(0.05), y: z.number().min(-0.05).max(0.05) })
    .nullable()
    .default(null),
  /** An outline around the letters. Width in fractions of the slide width. */
  stroke: z.object({ color: z.string().regex(HEX), width: z.number().min(0).max(0.02) }).nullable().default(null),
});

const shapeLayerSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.literal("shape"),
  box,
  kind: z.enum(["rect", "ellipse", "fade-up", "fade-down", "line"]),
  color: z.string().regex(HEX),
  opacity: z.number().min(0).max(1),
  radius: z.number().min(0).max(0.5).default(0),
  rotation: z.number().min(-180).max(180).default(0),
  stroke: z.object({ color: z.string().regex(HEX), width: z.number().min(0).max(0.05) }).nullable().default(null),
});

export const layerSchema = z.discriminatedUnion("type", [imageLayerSchema, textLayerSchema, shapeLayerSchema]);
export type ImageLayer = z.infer<typeof imageLayerSchema>;
export type TextLayer = z.infer<typeof textLayerSchema>;
export type ShapeLayer = z.infer<typeof shapeLayerSchema>;
export type Layer = z.infer<typeof layerSchema>;

export const MAX_LAYERS = 30;

export const designSchema = z.object({
  v: z.literal(1),
  /** The built-in layout it started from (for the picker), or "custom". */
  layout: z.string().max(40),
  background: z.string().regex(HEX),
  layers: z.array(layerSchema).max(MAX_LAYERS),
  /** How AI photos for this look should be described (kept with templates). */
  photoStyle: z.string().max(600).default(DEFAULT_PHOTO_STYLE),
});
export type Design = z.infer<typeof designSchema>;

/** Every image file the design uses. */
export function designPaths(d: Pick<Design, "layers">): string[] {
  return [...new Set(d.layers.flatMap((l) => (l.type === "image" && l.src ? [l.src.path] : [])))];
}

/** True when a path is one this post may use in a design. */
export function isDesignPathFor(postId: string, path: string): boolean {
  if (!DESIGN_PATH_RE.test(path)) return false;
  return path.startsWith("templates/") || path.startsWith(`${postId.toLowerCase()}/assets/`);
}

// ---------------------------------------------------------------- geometry

export const RATIO_ASPECT: Record<CropRatio, number> = { "1:1": 1, "4:5": 4 / 5, "1.91:1": 1.91 };

/**
 * Where to draw a photo so it covers its frame (like CSS object-fit: cover), zoomed and centred on its focal point,
 * without ever showing an edge. All in the same units as the frame.
 */
export function coverRect(
  frame: { x: number; y: number; w: number; h: number },
  img: { width: number; height: number },
  zoom: number,
  fx: number,
  fy: number,
): { x: number; y: number; w: number; h: number } {
  const scale = Math.max(frame.w / img.width, frame.h / img.height) * Math.max(1, zoom);
  const w = img.width * scale;
  const h = img.height * scale;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const x = clamp(frame.x + frame.w / 2 - fx * w, frame.x + frame.w - w, frame.x);
  const y = clamp(frame.y + frame.h / 2 - fy * h, frame.y + frame.h - h, frame.y);
  return { x, y, w, h };
}

/** The focal point after dragging a photo by (dx, dy) frame units, clamped so the frame stays covered. */
export function panFocus(
  frame: { w: number; h: number },
  img: { width: number; height: number },
  zoom: number,
  fx: number,
  fy: number,
  dx: number,
  dy: number,
): { fx: number; fy: number } {
  const scale = Math.max(frame.w / img.width, frame.h / img.height) * Math.max(1, zoom);
  const w = img.width * scale;
  const h = img.height * scale;
  const halfX = frame.w / 2 / w;
  const halfY = frame.h / 2 / h;
  const clamp = (v: number, lo: number, hi: number) => (lo > hi ? 0.5 : Math.min(hi, Math.max(lo, v)));
  return { fx: clamp(fx - dx / w, halfX, 1 - halfX), fy: clamp(fy - dy / h, halfY, 1 - halfY) };
}

/** Source pixels across the frame: below ~1080 × frame width the slide may look soft. */
export function effectivePixels(frameWidthPx: number, img: { width: number; height: number }, frameHeightPx: number, zoom: number): number {
  const scale = Math.max(frameWidthPx / img.width, frameHeightPx / img.height) * Math.max(1, zoom);
  return Math.round(frameWidthPx / scale);
}

/** The image generator's closest aspect ratio to the frame a photo will fill (it is cover-cropped after). */
export function generatorAspect(frameAspect: number): "3:2" | "1:1" | "9:16" {
  if (frameAspect >= 1.25) return "3:2";
  if (frameAspect <= 0.7) return "9:16";
  return "1:1";
}

/** The prompt for a new photo in the design's look. */
export function stylePrompt(subject: string, style: string): string {
  const s = subject.trim().replace(/\s+/g, " ");
  const st = style.trim().replace(/\s+/g, " ");
  return st ? `${s}. Style: ${st}`.slice(0, 1000) : s.slice(0, 1000);
}

// ---------------------------------------------------------------- layouts

let seq = 0;
export function layerId(prefix = "l"): string {
  seq = (seq + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

type TextInit = Partial<Omit<TextLayer, "type" | "box">> & { box: Partial<Box> & Pick<Box, "x" | "y" | "w"> };
export function textLayer(init: TextInit): TextLayer {
  const font = init.font ?? "sans";
  return {
    id: init.id ?? layerId("t"),
    type: "text",
    box: { h: 0.1, ...init.box },
    text: init.text ?? "Your text",
    role: init.role ?? "body",
    font,
    weight: clampWeight(font, init.weight ?? 500),
    size: init.size ?? 0.045,
    color: init.color ?? "#FFFFFF",
    align: init.align ?? "left",
    uppercase: init.uppercase ?? false,
    tracking: init.tracking ?? 0,
    lineHeight: init.lineHeight ?? 1.12,
    italic: init.italic ?? false,
    pill: init.pill ?? null,
    underline: init.underline ?? false,
    opacity: init.opacity ?? 1,
    rotation: init.rotation ?? 0,
    shadow: init.shadow ?? null,
    stroke: init.stroke ?? null,
  };
}

export const NO_ADJUST: ImageLayer["adjust"] = { brightness: 1, contrast: 1, saturation: 1, blur: 0, grayscale: false };

export function imageLayer(b: Box, init: Partial<Omit<ImageLayer, "type" | "box">> = {}): ImageLayer {
  return {
    id: init.id ?? layerId("i"),
    type: "image",
    box: b,
    src: init.src ?? null,
    zoom: init.zoom ?? 1,
    fx: init.fx ?? 0.5,
    fy: init.fy ?? 0.5,
    radius: init.radius ?? 0,
    tint: init.tint ?? null,
    adjust: init.adjust ?? { ...NO_ADJUST },
    flipX: init.flipX ?? false,
    opacity: init.opacity ?? 1,
    rotation: init.rotation ?? 0,
    stroke: init.stroke ?? null,
  };
}

export function shapeLayer(b: Box, init: Partial<Omit<ShapeLayer, "type" | "box">> = {}): ShapeLayer {
  return {
    id: init.id ?? layerId("s"),
    type: "shape",
    box: b,
    kind: init.kind ?? "rect",
    color: init.color ?? "#0A0A0A",
    opacity: init.opacity ?? 1,
    radius: init.radius ?? 0,
    rotation: init.rotation ?? 0,
    stroke: init.stroke ?? null,
  };
}

// Website surfaces and text colours (harrytaylorgolf.com theme tokens).
const INK = "#0A0A0A";
const PAPER = "#F4F2EE";
const RED = "#BC133E";
const WHITE = "#FFFFFF";
const STONE = "#B9B6B0";
const PAPER_TEXT = "#3B3934";
const ROYAL = "#083F97";
const AMBER = "#FFB800";
// Launch carousel colours.
const GREEN = "#1F3D2B";
const DEEP = "#0F2418";
const CREAM = "#F4EFE3";
const SAND = "#E6D9B8";

/** The website's headline style: Space Grotesk bold, uppercase, tight. */
export const WEBSITE_HEADLINE = { font: "display", weight: 700, uppercase: true, tracking: -0.02, lineHeight: 0.98, italic: false } as const;
/** The website's small labels: JetBrains Mono, uppercase, spaced out. */
export const WEBSITE_LABEL = { font: "mono", weight: 500, uppercase: true, tracking: 0.12, lineHeight: 1.2, italic: false } as const;
/** The website's body copy: Inter. */
export const WEBSITE_BODY = { font: "sans", weight: 400, uppercase: false, tracking: 0, lineHeight: 1.35, italic: false } as const;

const headline = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "headline", ...WEBSITE_HEADLINE, size: 0.088, color: WHITE, ...extra });
const sub = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "sub", ...WEBSITE_BODY, size: 0.034, color: STONE, ...extra });
const tag = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "tag", ...WEBSITE_LABEL, size: 0.022, color: WHITE, pill: { color: RED, outline: false, radius: 0.15, pad: 1 }, ...extra });
const footer = (b: TextInit["box"], color = WHITE) =>
  textLayer({ text: "HARRY TAYLOR GOLF", box: b, role: "footer", ...WEBSITE_LABEL, weight: 600, size: 0.02, color, tracking: 0.18 });

// The launch carousel's look (serif headline over green), kept as its own layouts.
const serifHeadline = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "headline", font: "serif", weight: 600, size: 0.085, color: WHITE, lineHeight: 1.04, tracking: -0.01, ...extra });
const carouselSub = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "sub", font: "sans", weight: 500, size: 0.036, color: WHITE, lineHeight: 1.3, ...extra });
const carouselTag = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "tag", font: "sans", weight: 600, size: 0.026, color: CREAM, pill: { color: SAND, outline: true, radius: 1, pad: 1 }, ...extra });
const carouselFooter = (b: TextInit["box"], color = WHITE) =>
  textLayer({ text: "HARRY TAYLOR GOLF", box: b, role: "footer", font: "sans", weight: 700, size: 0.022, color, tracking: 0.18, uppercase: true });

export interface LayoutDef {
  key: string;
  name: string;
  /** How many photos it shows. */
  photos: number;
  build: () => Design;
}

const doc = (layout: string, background: string, layers: Layer[]): Design => ({ v: 1, layout, background, layers, photoStyle: DEFAULT_PHOTO_STYLE });

export const LAYOUTS: LayoutDef[] = [
  {
    key: "hero",
    name: "Photo + headline",
    photos: 1,
    build: () =>
      doc("hero", INK, [
        imageLayer({ x: 0, y: 0, w: 1, h: 1 }),
        shapeLayer({ x: 0, y: 0, w: 1, h: 0.6 }, { kind: "fade-down", color: INK, opacity: 0.85 }),
        tag("Now open", { x: 0.07, y: 0.07, w: 0.5 }),
        headline("The HTG shop is open.", { x: 0.07, y: 0.14, w: 0.84 }),
        sub("Designed by Harry Taylor.", { x: 0.07, y: 0.4, w: 0.8 }),
      ]),
  },
  {
    key: "photo",
    name: "Full photo",
    photos: 1,
    build: () => doc("photo", INK, [imageLayer({ x: 0, y: 0, w: 1, h: 1 })]),
  },
  {
    key: "bottom",
    name: "Photo, caption at bottom",
    photos: 1,
    build: () =>
      doc("bottom", INK, [
        imageLayer({ x: 0, y: 0, w: 1, h: 1 }),
        shapeLayer({ x: 0, y: 0.4, w: 1, h: 0.6 }, { kind: "fade-up", color: INK, opacity: 0.92 }),
        headline("Find your fit.", { x: 0.07, y: 0.68, w: 0.86 }),
        sub("Get the best. Link in bio.", { x: 0.07, y: 0.85, w: 0.86 }),
      ]),
  },
  {
    key: "card",
    name: "Ink headline card",
    photos: 0,
    build: () =>
      doc("card", INK, [
        tag("Learn from Harry", { x: 0.08, y: 0.1, w: 0.6 }),
        headline("Education before promotion.", { x: 0.08, y: 0.2, w: 0.84 }, { size: 0.105 }),
        sub("PGA member. Former Tour player. Club designer for the game's best.", { x: 0.08, y: 0.6, w: 0.8 }),
        shapeLayer({ x: 0.08, y: 0.86, w: 0.84, h: 0.003 }, { kind: "line", color: RED, opacity: 1 }),
        footer({ x: 0.08, y: 0.89, w: 0.84 }),
      ]),
  },
  {
    key: "red",
    name: "Red headline card",
    photos: 0,
    build: () =>
      doc("red", RED, [
        tag("Pre-order", { x: 0.08, y: 0.1, w: 0.6 }, { pill: { color: WHITE, outline: true, radius: 0.15, pad: 1 } }),
        headline("Built to be played.", { x: 0.08, y: 0.22, w: 0.84 }, { size: 0.115 }),
        sub("Ships in January. Limited first run.", { x: 0.08, y: 0.62, w: 0.8 }, { color: WHITE }),
        footer({ x: 0.08, y: 0.9, w: 0.84 }),
      ]),
  },
  {
    key: "paper",
    name: "Paper headline card",
    photos: 0,
    build: () =>
      doc("paper", PAPER, [
        tag("Fitting tip", { x: 0.08, y: 0.1, w: 0.6 }),
        headline("Lie angle changes everything.", { x: 0.08, y: 0.2, w: 0.84 }, { color: INK, size: 0.1 }),
        sub("Two degrees upright can send a perfect strike ten yards left.", { x: 0.08, y: 0.6, w: 0.8 }, { color: PAPER_TEXT }),
        shapeLayer({ x: 0.08, y: 0.86, w: 0.84, h: 0.003 }, { kind: "line", color: INK, opacity: 1 }),
        footer({ x: 0.08, y: 0.89, w: 0.84 }, INK),
      ]),
  },
  {
    key: "stat",
    name: "Big number",
    photos: 0,
    build: () =>
      doc("stat", ROYAL, [
        tag("By the numbers", { x: 0.08, y: 0.1, w: 0.6 }, { pill: { color: AMBER, outline: false, radius: 0.15, pad: 1 }, color: INK }),
        headline("$497", { x: 0.08, y: 0.24, w: 0.84 }, { size: 0.26, color: PAPER, tracking: -0.04 }),
        sub("Three high-toe wedges, fitted to your swing.", { x: 0.08, y: 0.58, w: 0.8 }, { color: PAPER, size: 0.04 }),
        footer({ x: 0.08, y: 0.9, w: 0.84 }, AMBER),
      ]),
  },
  {
    key: "split",
    name: "Photo over ink panel",
    photos: 1,
    build: () =>
      doc("split", INK, [
        imageLayer({ x: 0, y: 0, w: 1, h: 0.62 }),
        headline("High-toe wedges", { x: 0.07, y: 0.67, w: 0.86 }, { size: 0.075 }),
        sub("3 wedges $497  ·  1 wedge $179", { x: 0.07, y: 0.8, w: 0.86 }),
        footer({ x: 0.07, y: 0.91, w: 0.86 }, RED),
      ]),
  },
  {
    key: "duo",
    name: "Two photos",
    photos: 2,
    build: () =>
      doc("duo", PAPER, [
        imageLayer({ x: 0.04, y: 0.04, w: 0.44, h: 0.72 }, { radius: 0.004 }),
        imageLayer({ x: 0.52, y: 0.04, w: 0.44, h: 0.72 }, { radius: 0.004 }),
        headline("Before and after the fitting.", { x: 0.06, y: 0.8, w: 0.88 }, { color: INK, size: 0.058 }),
        footer({ x: 0.06, y: 0.93, w: 0.88 }, RED),
      ]),
  },
  {
    key: "grid",
    name: "Grid of four",
    photos: 4,
    build: () =>
      doc("grid", PAPER, [
        imageLayer({ x: 0.03, y: 0.03, w: 0.455, h: 0.455 }, { radius: 0.004 }),
        imageLayer({ x: 0.515, y: 0.03, w: 0.455, h: 0.455 }, { radius: 0.004 }),
        imageLayer({ x: 0.03, y: 0.515, w: 0.455, h: 0.455 }, { radius: 0.004 }),
        imageLayer({ x: 0.515, y: 0.515, w: 0.455, h: 0.455 }, { radius: 0.004 }),
      ]),
  },
  {
    key: "quote",
    name: "Quote",
    photos: 0,
    build: () =>
      doc("quote", PAPER, [
        textLayer({ text: "“", box: { x: 0.08, y: 0.06, w: 0.3 }, role: "tag", font: "display", weight: 700, size: 0.3, color: RED, lineHeight: 1 }),
        headline("Correct fitting matters more than any club in the bag.", { x: 0.08, y: 0.32, w: 0.84 }, { color: INK, size: 0.07 }),
        sub("Harry Taylor, PGA", { x: 0.08, y: 0.74, w: 0.84 }, { ...WEBSITE_LABEL, color: RED, size: 0.026 }),
        footer({ x: 0.08, y: 0.9, w: 0.84 }, INK),
      ]),
  },
  {
    key: "carousel",
    name: "Launch carousel (green)",
    photos: 1,
    build: () =>
      doc("carousel", DEEP, [
        imageLayer({ x: 0, y: 0, w: 1, h: 1 }),
        shapeLayer({ x: 0, y: 0, w: 1, h: 0.55 }, { kind: "fade-down", color: DEEP, opacity: 0.85 }),
        carouselTag("Now open", { x: 0.07, y: 0.07, w: 0.5 }),
        serifHeadline("The HTG shop is open.", { x: 0.07, y: 0.14, w: 0.8 }),
        carouselSub("Designed by Harry Taylor.", { x: 0.07, y: 0.36, w: 0.8 }),
      ]),
  },
  {
    key: "carousel-card",
    name: "Green card (carousel)",
    photos: 0,
    build: () =>
      doc("carousel-card", GREEN, [
        carouselTag("Learn from Harry", { x: 0.08, y: 0.1, w: 0.6 }),
        serifHeadline("Education before promotion.", { x: 0.08, y: 0.2, w: 0.84 }, { size: 0.1 }),
        carouselSub("PGA member. Former Tour player. Club designer for the game's best.", { x: 0.08, y: 0.55, w: 0.8 }),
        shapeLayer({ x: 0.08, y: 0.86, w: 0.84, h: 0.003 }, { kind: "line", color: SAND, opacity: 0.6 }),
        carouselFooter({ x: 0.08, y: 0.89, w: 0.84 }),
      ]),
  },
];

/**
 * Restyles every text layer in the website's type (Space Grotesk headlines, Inter body, JetBrains Mono labels),
 * keeping words, sizes and positions.
 */
export function applyWebsiteType(d: Design): Design {
  const out: Design = structuredClone(d);
  for (const l of out.layers) {
    if (l.type !== "text") continue;
    const style = l.role === "headline" ? WEBSITE_HEADLINE : l.role === "tag" || l.role === "footer" ? WEBSITE_LABEL : WEBSITE_BODY;
    Object.assign(l, style);
    if (l.pill) l.pill = { ...l.pill, radius: 0.15 };
  }
  return out;
}

/** Recolours a design to a theme: background, headline, other text, and accents (tags, lines, small shapes). */
export function applyTheme(d: Design, key: ThemeKey): Design {
  const t = THEMES.find((x) => x.key === key);
  if (!t) return d;
  const out: Design = structuredClone(d);
  const old = out.background.toUpperCase();
  out.background = t.background;
  for (const l of out.layers) {
    if (l.type === "text") {
      if (l.pill) {
        l.pill = { ...l.pill, color: l.pill.outline ? t.heading : t.accent };
        l.color = l.pill.outline ? t.heading : contrastText(t.accent);
      } else if (l.role === "headline") l.color = t.heading;
      else if (l.role === "footer") l.color = t.accent === t.background ? t.heading : t.accent;
      else l.color = t.text;
    } else if (l.type === "shape") {
      // Fades blend photos into the background, so they follow it; other shapes become the accent.
      if (l.kind === "fade-up" || l.kind === "fade-down" || l.color.toUpperCase() === old) l.color = t.background;
      else l.color = t.accent;
    } else if (l.type === "image" && l.tint && l.tint.color.toUpperCase() === old) {
      l.tint = { ...l.tint, color: t.background };
    }
  }
  return out;
}

/** Black or white, whichever reads better on the colour. */
export function contrastText(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.4 ? "#0A0A0A" : "#FFFFFF";
}

export function layoutByKey(key: string): LayoutDef | undefined {
  return LAYOUTS.find((l) => l.key === key);
}

/** The photo frames in drawing order. */
export function imageLayers(d: Pick<Design, "layers">): ImageLayer[] {
  return d.layers.filter((l): l is ImageLayer => l.type === "image");
}

/**
 * Switches to another layout or a saved template, keeping what the team already put in: photos fill the new empty
 * frames in order (with their focal points). For built-in layouts text moves over by role too (headline to
 * headline and so on); a template keeps its own words unless `text` is set.
 */
export function applyLayout(current: Design | null, next: Design, opts: { text?: boolean } = {}): Design {
  const out: Design = structuredClone(next);
  for (const l of out.layers) l.id = layerId(l.type[0]);
  if (!current) return out;
  const keepText = opts.text ?? true;
  if (keepText) out.photoStyle = current.photoStyle;
  const photos = imageLayers(current).filter((l) => l.src);
  let i = 0;
  for (const l of out.layers) {
    if (l.type === "image" && !l.src && i < photos.length) {
      const p = photos[i++];
      l.src = p.src;
      l.fx = p.fx;
      l.fy = p.fy;
    }
  }
  if (!keepText) return out;
  const texts = current.layers.filter((l): l is TextLayer => l.type === "text");
  for (const l of out.layers) {
    if (l.type !== "text" || l.role === "footer") continue;
    const same = texts.find((t) => t.role === l.role);
    if (same) l.text = same.text;
  }
  return out;
}

/**
 * Variations with the same look: one design per photo group, each a copy of `base` with its photo frames filled
 * from the group (frames without a new photo keep the base's). Text and styling stay identical.
 */
export function variations(base: Design, groups: ImageSrc[][]): Design[] {
  return groups.map((group) => {
    const d: Design = structuredClone(base);
    let i = 0;
    for (const l of d.layers) {
      l.id = layerId(l.type[0]);
      if (l.type === "image" && i < group.length) {
        l.src = group[i++];
        l.fx = 0.5;
        l.fy = 0.5;
        l.zoom = 1;
      }
    }
    return d;
  });
}

/** Splits picked photos into groups the size of the design's photo frames (at least one per group). */
export function groupPhotos<T>(photos: T[], perSlide: number): T[][] {
  const n = Math.max(1, perSlide);
  const out: T[][] = [];
  for (let i = 0; i < photos.length; i += n) out.push(photos.slice(i, i + n));
  return out;
}

/** Parses stored JSON into a design, or null if it is not one. */
export function parseDesign(value: unknown): Design | null {
  const r = designSchema.safeParse(value);
  return r.success ? r.data : null;
}
