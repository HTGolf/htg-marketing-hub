/**
 * The slide designer's document model: a background colour and layers (photos, text, shapes) placed in fractions of
 * the slide, so one design renders at any of the three post ratios. Brand fonts and colours, the built-in layouts,
 * and the pure maths the canvas renderer and the server share. No DOM and no network, so it is unit tested.
 */
import { z } from "zod";
import type { CropRatio } from "./types";

// ---------------------------------------------------------------- brand kit

/** Brand fonts. The family names are the @fontsource-variable packages the editor loads. */
export const DESIGN_FONTS = {
  serif: { label: "Fraunces (headline serif)", family: '"Fraunces Variable", Georgia, serif' },
  sans: { label: "Inter (clean sans)", family: '"Inter Variable", "Helvetica Neue", Arial, sans-serif' },
  condensed: { label: "Oswald (bold condensed)", family: '"Oswald Variable", "Arial Narrow", sans-serif' },
} as const;
export type FontKey = keyof typeof DESIGN_FONTS;
export const FONT_KEYS = Object.keys(DESIGN_FONTS) as FontKey[];

/** Harry Taylor Golf colours: HTG red plus the deep greens, cream and sand of the launch carousel. */
export const BRAND_COLORS = [
  { name: "Fairway green", hex: "#1F3D2B" },
  { name: "Deep green", hex: "#0F2418" },
  { name: "HTG red", hex: "#BC133E" },
  { name: "Cream", hex: "#F4EFE3" },
  { name: "Sand", hex: "#E6D9B8" },
  { name: "White", hex: "#FFFFFF" },
  { name: "Ink", hex: "#141414" },
] as const;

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
  /** A rounded label behind the text, like the "Pre-order" tags. */
  pill: z.object({ color: z.string().regex(HEX), outline: z.boolean() }).nullable().default(null),
});

const shapeLayerSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.literal("shape"),
  box,
  kind: z.enum(["rect", "fade-up", "fade-down", "line"]),
  color: z.string().regex(HEX),
  opacity: z.number().min(0).max(1),
  radius: z.number().min(0).max(0.5).default(0),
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
  return {
    id: init.id ?? layerId("t"),
    type: "text",
    box: { h: 0.1, ...init.box },
    text: init.text ?? "Your text",
    role: init.role ?? "body",
    font: init.font ?? "sans",
    weight: init.weight ?? 500,
    size: init.size ?? 0.045,
    color: init.color ?? "#FFFFFF",
    align: init.align ?? "left",
    uppercase: init.uppercase ?? false,
    tracking: init.tracking ?? 0,
    lineHeight: init.lineHeight ?? 1.12,
    italic: init.italic ?? false,
    pill: init.pill ?? null,
  };
}

export function imageLayer(b: Box, init: Partial<Omit<ImageLayer, "type" | "box">> = {}): ImageLayer {
  return { id: init.id ?? layerId("i"), type: "image", box: b, src: init.src ?? null, zoom: init.zoom ?? 1, fx: init.fx ?? 0.5, fy: init.fy ?? 0.5, radius: init.radius ?? 0, tint: init.tint ?? null };
}

export function shapeLayer(b: Box, init: Partial<Omit<ShapeLayer, "type" | "box">> = {}): ShapeLayer {
  return { id: init.id ?? layerId("s"), type: "shape", box: b, kind: init.kind ?? "rect", color: init.color ?? "#0F2418", opacity: init.opacity ?? 1, radius: init.radius ?? 0 };
}

const GREEN = "#1F3D2B";
const DEEP = "#0F2418";
const CREAM = "#F4EFE3";
const SAND = "#E6D9B8";
const RED = "#BC133E";
const WHITE = "#FFFFFF";
const INK = "#141414";

const headline = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "headline", font: "serif", weight: 600, size: 0.085, color: WHITE, lineHeight: 1.04, tracking: -0.01, ...extra });
const sub = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "sub", font: "sans", weight: 500, size: 0.036, color: WHITE, lineHeight: 1.3, ...extra });
const tag = (text: string, b: TextInit["box"], extra: Partial<TextLayer> = {}) =>
  textLayer({ text, box: b, role: "tag", font: "sans", weight: 600, size: 0.026, color: CREAM, pill: { color: SAND, outline: true }, ...extra });
const footer = (b: TextInit["box"], color = WHITE) =>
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
      doc("hero", DEEP, [
        imageLayer({ x: 0, y: 0, w: 1, h: 1 }),
        shapeLayer({ x: 0, y: 0, w: 1, h: 0.55 }, { kind: "fade-down", color: DEEP, opacity: 0.85 }),
        tag("Now open", { x: 0.07, y: 0.07, w: 0.5 }),
        headline("The HTG shop is open.", { x: 0.07, y: 0.14, w: 0.8 }),
        sub("Designed by Harry Taylor.", { x: 0.07, y: 0.36, w: 0.8 }),
      ]),
  },
  {
    key: "photo",
    name: "Full photo",
    photos: 1,
    build: () => doc("photo", DEEP, [imageLayer({ x: 0, y: 0, w: 1, h: 1 })]),
  },
  {
    key: "bottom",
    name: "Photo, caption at bottom",
    photos: 1,
    build: () =>
      doc("bottom", DEEP, [
        imageLayer({ x: 0, y: 0, w: 1, h: 1 }),
        shapeLayer({ x: 0, y: 0.45, w: 1, h: 0.55 }, { kind: "fade-up", color: DEEP, opacity: 0.9 }),
        headline("Find Your Fit.", { x: 0.07, y: 0.7, w: 0.86 }),
        sub("Get the best. Link in bio.", { x: 0.07, y: 0.84, w: 0.86 }),
      ]),
  },
  {
    key: "card",
    name: "Headline card",
    photos: 0,
    build: () =>
      doc("card", GREEN, [
        tag("Learn from Harry", { x: 0.08, y: 0.1, w: 0.6 }),
        headline("Education before promotion.", { x: 0.08, y: 0.2, w: 0.84 }, { size: 0.1 }),
        sub("PGA member. Former Tour player. Club designer for the game's best.", { x: 0.08, y: 0.55, w: 0.8 }),
        shapeLayer({ x: 0.08, y: 0.86, w: 0.84, h: 0.003 }, { kind: "line", color: SAND, opacity: 0.6 }),
        footer({ x: 0.08, y: 0.89, w: 0.84 }),
      ]),
  },
  {
    key: "split",
    name: "Photo over colour panel",
    photos: 1,
    build: () =>
      doc("split", GREEN, [
        imageLayer({ x: 0, y: 0, w: 1, h: 0.62 }),
        headline("High-toe wedges", { x: 0.07, y: 0.67, w: 0.86 }, { size: 0.075 }),
        sub("3 wedges $497  ·  1 wedge $179", { x: 0.07, y: 0.8, w: 0.86 }),
        footer({ x: 0.07, y: 0.9, w: 0.86 }, SAND),
      ]),
  },
  {
    key: "duo",
    name: "Two photos",
    photos: 2,
    build: () =>
      doc("duo", CREAM, [
        imageLayer({ x: 0.04, y: 0.04, w: 0.44, h: 0.72 }, { radius: 0.015 }),
        imageLayer({ x: 0.52, y: 0.04, w: 0.44, h: 0.72 }, { radius: 0.015 }),
        headline("Before and after the fitting.", { x: 0.06, y: 0.8, w: 0.88 }, { color: INK, size: 0.06 }),
        footer({ x: 0.06, y: 0.93, w: 0.88 }, RED),
      ]),
  },
  {
    key: "grid",
    name: "Grid of four",
    photos: 4,
    build: () =>
      doc("grid", CREAM, [
        imageLayer({ x: 0.03, y: 0.03, w: 0.455, h: 0.455 }, { radius: 0.01 }),
        imageLayer({ x: 0.515, y: 0.03, w: 0.455, h: 0.455 }, { radius: 0.01 }),
        imageLayer({ x: 0.03, y: 0.515, w: 0.455, h: 0.455 }, { radius: 0.01 }),
        imageLayer({ x: 0.515, y: 0.515, w: 0.455, h: 0.455 }, { radius: 0.01 }),
      ]),
  },
  {
    key: "quote",
    name: "Quote",
    photos: 0,
    build: () =>
      doc("quote", CREAM, [
        textLayer({ text: "“", box: { x: 0.08, y: 0.08, w: 0.3 }, role: "tag", font: "serif", weight: 700, size: 0.28, color: RED, lineHeight: 1 }),
        headline("Correct fitting matters more than any club in the bag.", { x: 0.08, y: 0.32, w: 0.84 }, { color: INK, size: 0.07, italic: true }),
        sub("Harry Taylor, PGA", { x: 0.08, y: 0.72, w: 0.84 }, { color: RED, weight: 600 }),
        footer({ x: 0.08, y: 0.9, w: 0.84 }, INK),
      ]),
  },
];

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
