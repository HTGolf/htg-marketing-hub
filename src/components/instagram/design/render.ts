/**
 * Draws a slide design onto a canvas. The editor uses it at screen size and the save uses it at Instagram's size
 * (1080 px wide), so what the team sees is what gets posted. Browser only.
 */
import { DESIGN_FONTS, coverRect, type Box, type Design, type ImageLayer, type ShapeLayer, type TextLayer } from "@/lib/instagram/design";

export type ImageLookup = (path: string) => HTMLImageElement | null;

export interface RenderOptions {
  /** Draw "Add a photo" in empty frames (the editor). The saved slide shows a plain panel instead. */
  placeholders?: boolean;
}

/** Each layer's drawn area, in fractions of the slide, for clicking and the selection box. */
export type Bounds = Map<string, Box>;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function hexAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Relative luminance, to pick a readable placeholder colour. */
function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 140;
}

export function fontString(l: Pick<TextLayer, "italic" | "weight" | "font">, px: number): string {
  return `${l.italic ? "italic " : ""}${l.weight} ${px}px ${DESIGN_FONTS[l.font].family}`;
}

/** Waits for the brand fonts a design uses, so the first draw isn't in a fallback font. */
export async function loadDesignFonts(design: Pick<Design, "layers">): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const wanted = new Set(design.layers.filter((l): l is TextLayer => l.type === "text").map((l) => fontString(l, 40)));
  await Promise.all([...wanted].map((f) => document.fonts.load(f).catch(() => null)));
}

/** Rotates the context by `deg` around the centre of a pixel box. */
function rotateAround(ctx: CanvasRenderingContext2D, deg: number, x: number, y: number, w: number, h: number) {
  if (!deg) return;
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.translate(cx, cy);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.translate(-cx, -cy);
}

/** The CSS filter for a photo's adjustments, or "none". Blur is in fractions of the slide width. */
export function imageFilter(adjust: ImageLayer["adjust"], W: number): string {
  const parts: string[] = [];
  if (adjust.brightness !== 1) parts.push(`brightness(${adjust.brightness})`);
  if (adjust.contrast !== 1) parts.push(`contrast(${adjust.contrast})`);
  if (adjust.saturation !== 1) parts.push(`saturate(${adjust.saturation})`);
  if (adjust.grayscale) parts.push("grayscale(1)");
  if (adjust.blur > 0) parts.push(`blur(${(adjust.blur * W).toFixed(2)}px)`);
  return parts.length ? parts.join(" ") : "none";
}

function drawImage(ctx: CanvasRenderingContext2D, l: ImageLayer, W: number, H: number, bg: string, lookup: ImageLookup, opts: RenderOptions) {
  const x = l.box.x * W;
  const y = l.box.y * H;
  const w = l.box.w * W;
  const h = l.box.h * H;
  ctx.save();
  ctx.globalAlpha = l.opacity;
  rotateAround(ctx, l.rotation, x, y, w, h);
  ctx.save();
  roundRect(ctx, x, y, w, h, l.radius * W);
  ctx.clip();
  const img = l.src ? lookup(l.src.path) : null;
  if (img && img.complete && img.naturalWidth > 0 && l.src) {
    const r = coverRect({ x, y, w, h }, { width: l.src.width, height: l.src.height }, l.zoom, l.fx, l.fy);
    const filter = imageFilter(l.adjust, W);
    if (filter !== "none") ctx.filter = filter;
    if (l.flipX) {
      // Mirror around the frame's centre; the crop mirrors with it.
      ctx.translate(x + w / 2, 0);
      ctx.scale(-1, 1);
      ctx.translate(-(x + w / 2), 0);
    }
    ctx.drawImage(img, r.x, r.y, r.w, r.h);
    ctx.filter = "none";
  } else {
    const dark = isDark(bg);
    ctx.fillStyle = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(x, y, w, h);
    if (opts.placeholders) {
      ctx.fillStyle = dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.45)";
      ctx.font = `500 ${Math.max(11, W * 0.03)}px ${DESIGN_FONTS.sans.family}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(l.src ? "Loading photo…" : "Add a photo", x + w / 2, y + h / 2);
    }
  }
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, l.radius * W);
  ctx.clip();
  if (l.tint && l.tint.opacity > 0) {
    ctx.fillStyle = hexAlpha(l.tint.color, l.tint.opacity);
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
  if (l.stroke && l.stroke.width > 0) {
    const sw = l.stroke.width * W;
    roundRect(ctx, x + sw / 2, y + sw / 2, w - sw, h - sw, Math.max(0, l.radius * W - sw / 2));
    ctx.lineWidth = sw;
    ctx.strokeStyle = l.stroke.color;
    ctx.stroke();
  }
  ctx.restore();
}

function drawShape(ctx: CanvasRenderingContext2D, l: ShapeLayer, W: number, H: number) {
  const x = l.box.x * W;
  const y = l.box.y * H;
  const w = l.box.w * W;
  const h = l.box.h * H;
  ctx.save();
  rotateAround(ctx, l.rotation, x, y, w, h);
  if (l.kind === "fade-up" || l.kind === "fade-down") {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    const solid = hexAlpha(l.color, l.opacity);
    const clear = hexAlpha(l.color, 0);
    g.addColorStop(0, l.kind === "fade-up" ? clear : solid);
    g.addColorStop(1, l.kind === "fade-up" ? solid : clear);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  } else {
    if (l.kind === "ellipse") {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
    } else roundRect(ctx, x, y, w, Math.max(h, 1), l.radius * W);
    if (l.opacity > 0) {
      ctx.fillStyle = hexAlpha(l.color, l.opacity);
      ctx.fill();
    }
    if (l.stroke && l.stroke.width > 0) {
      ctx.lineWidth = l.stroke.width * W;
      ctx.strokeStyle = l.stroke.color;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Word-wraps text to a width, keeping the team's own line breaks. */
export function wrapLines(measure: (s: string) => number, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > maxWidth) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

function drawText(ctx: CanvasRenderingContext2D, l: TextLayer, W: number, H: number): Box {
  const px = l.size * W;
  const text = l.uppercase ? l.text.toUpperCase() : l.text;
  ctx.save();
  ctx.font = fontString(l, px);
  const spacing = l.tracking * px;
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in c) c.letterSpacing = `${spacing}px`;
  ctx.textBaseline = "top";
  const x = l.box.x * W;
  const y = l.box.y * H;
  const boxW = l.box.w * W;
  const pad = l.pill ? l.pill.pad : 0;
  const padX = l.pill ? px * 0.75 * pad : 0;
  const padY = l.pill ? px * 0.4 * pad : 0;
  const lines = wrapLines((s) => ctx.measureText(s).width, text, Math.max(10, boxW - padX * 2));
  const lh = px * l.lineHeight;
  const widths = lines.map((s) => ctx.measureText(s).width);
  const textW = Math.max(0, ...widths);
  const textH = lines.length * lh;

  let bounds: Box = { x: l.box.x, y: l.box.y, w: l.box.w, h: textH / H };
  let pillRect: { x: number; y: number; w: number; h: number } | null = null;
  if (l.pill) {
    const pw = textW + padX * 2;
    const ph = Math.max(px, textH + padY * 2 - (lh - px));
    const px0 = l.align === "center" ? x + (boxW - pw) / 2 : l.align === "right" ? x + boxW - pw : x;
    pillRect = { x: px0, y, w: pw, h: ph };
    bounds = { x: px0 / W, y: l.box.y, w: pw / W, h: ph / H };
  }
  ctx.globalAlpha = l.opacity;
  rotateAround(ctx, l.rotation, bounds.x * W, bounds.y * H, bounds.w * W, bounds.h * H);
  if (l.pill && pillRect) {
    roundRect(ctx, pillRect.x, pillRect.y, pillRect.w, pillRect.h, (pillRect.h / 2) * l.pill.radius);
    if (l.pill.outline) {
      ctx.lineWidth = Math.max(1, W * 0.002);
      ctx.strokeStyle = l.pill.color;
      ctx.stroke();
    } else {
      ctx.fillStyle = l.pill.color;
      ctx.fill();
    }
  }
  ctx.textAlign = l.align;
  const ax = l.align === "center" ? x + boxW / 2 : l.align === "right" ? x + boxW - padX : x + padX;
  // Letter spacing adds space after the last letter too; shift centred and right text back by half / all of it.
  const shift = l.align === "center" ? spacing / 2 : l.align === "right" ? spacing : 0;
  const rows = lines.map((s, i) => ({ s, w: widths[i], x: ax + shift, y: y + padY + i * lh + (lh - px) / 2 }));

  if (l.shadow && l.shadow.opacity > 0) {
    ctx.shadowColor = hexAlpha(l.shadow.color, l.shadow.opacity);
    ctx.shadowBlur = l.shadow.blur * W;
    ctx.shadowOffsetX = l.shadow.x * W;
    ctx.shadowOffsetY = l.shadow.y * W;
  }
  if (l.stroke && l.stroke.width > 0) {
    // The outline sits behind the fill so the letters keep their shape.
    ctx.lineWidth = l.stroke.width * W * 2;
    ctx.lineJoin = "round";
    ctx.strokeStyle = l.stroke.color;
    for (const r of rows) ctx.strokeText(r.s, r.x, r.y);
    ctx.shadowColor = "transparent";
  }
  ctx.fillStyle = l.color;
  for (const r of rows) ctx.fillText(r.s, r.x, r.y);
  ctx.shadowColor = "transparent";
  if (l.underline) {
    const t = Math.max(1, px * 0.06);
    for (const r of rows) {
      const w = r.w - spacing;
      const left = l.align === "center" ? ax - w / 2 : l.align === "right" ? ax - w : ax;
      ctx.fillRect(left, r.y + px * 1.02, w, t);
    }
  }
  ctx.restore();
  return bounds;
}

/** Each layer's rotation in degrees, for hit-testing and the selection box. */
export function layerRotation(l: Design["layers"][number]): number {
  return l.rotation ?? 0;
}

/**
 * True when a point (fractions of the slide) falls inside a box rotated by `deg` around its centre. W and H keep
 * the maths in pixels so non-square slides rotate correctly.
 */
export function hitsBox(b: Box, deg: number, px: number, py: number, W: number, H: number): boolean {
  const cx = (b.x + b.w / 2) * W;
  const cy = (b.y + b.h / 2) * H;
  const a = (-deg * Math.PI) / 180;
  const dx = px * W - cx;
  const dy = py * H - cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  const pad = Math.max(4, 0.004 * W);
  return Math.abs(lx) <= (b.w * W) / 2 + pad && Math.abs(ly) <= Math.max((b.h * H) / 2, 6) + pad;
}

/** Draws the whole slide at W × H and returns where each layer landed. */
export function renderDesign(ctx: CanvasRenderingContext2D, design: Design, W: number, H: number, lookup: ImageLookup, opts: RenderOptions = {}): Bounds {
  const bounds: Bounds = new Map();
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = design.background;
  ctx.fillRect(0, 0, W, H);
  for (const l of design.layers) {
    if (l.type === "image") {
      drawImage(ctx, l, W, H, design.background, lookup, opts);
      bounds.set(l.id, l.box);
    } else if (l.type === "shape") {
      drawShape(ctx, l, W, H);
      bounds.set(l.id, l.box);
    } else {
      bounds.set(l.id, drawText(ctx, l, W, H));
    }
  }
  ctx.restore();
  return bounds;
}

/** Loads an image for drawing on a canvas that is later exported (cross-origin with CORS, or it taints). */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = url;
  });
}

/** Renders the slide at full size as a JPEG for upload. */
export async function renderJpeg(design: Design, W: number, H: number, lookup: ImageLookup): Promise<Blob> {
  await loadDesignFonts(design);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  renderDesign(ctx, design, W, H, lookup);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("export failed"))), "image/jpeg", 0.92));
}
