/**
 * Pure Instagram rules: caption limits and counts, the feed's caption truncation, crop maths for the three allowed
 * ratios, the profile grid tile, and what a post needs before it can be scheduled or published. No network, so it
 * is unit tested.
 *
 * Limits come from Meta's IG User Media reference (caption: 2,200 characters, 30 hashtags, 20 @ tags; images:
 * JPEG, 8 MB, aspect ratio 4:5 to 1.91:1, width 320 to 1440) and the content publishing guide (carousels of up to
 * 10 items, every image cropped to the first one's ratio).
 */
import type { Crop, CropRatio, MediaRow, PostFormat } from "./types";

export const MAX_CAPTION = 2200;
export const MAX_HASHTAGS = 30;
export const MAX_MENTIONS = 20;
export const MAX_CAROUSEL = 10;
export const MIN_CAROUSEL = 2;
/** Instagram's upload limit for a published JPEG. */
export const MAX_FINAL_BYTES = 8 * 1024 * 1024;
/** Originals the team uploads (the bucket's limit too). */
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
/** Signed links the browser shows images through (seconds). */
export const VIEW_URL_TTL = 15 * 60;
/** Signed link Instagram fetches the final JPEG from (seconds). Containers are created right after. */
export const PUBLISH_URL_TTL = 60 * 60;

/**
 * The feed shows about this many characters (and at most two lines) before "… more". Instagram does not publish
 * the exact rule; 125 characters is the widely used guideline and the app cuts earlier on narrow phones.
 */
export const CAPTION_PREVIEW_CHARS = 125;
export const CAPTION_PREVIEW_LINES = 2;

/** Profile grid tiles have been 3:4 (portrait) since early 2025; each post is centre-cropped into its tile. */
export const GRID_TILE_RATIO = 3 / 4;

export const RATIO_VALUE: Record<CropRatio, number> = { "1:1": 1, "4:5": 4 / 5, "1.91:1": 1.91 };
/** Output size per ratio, 1080 px wide (Instagram's recommended width; it accepts 320 to 1440). */
export const OUTPUT_SIZE: Record<CropRatio, { width: number; height: number }> = {
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
  // 1080 / 1.91 = 565.4; 566 keeps the result (1.908) inside Instagram's 1.91:1 limit.
  "1.91:1": { width: 1080, height: 566 },
};
export const RATIO_LABEL: Record<CropRatio, string> = { "1:1": "Square 1:1", "4:5": "Portrait 4:5", "1.91:1": "Landscape 1.91:1" };
/** Instagram's allowed range for feed images (width / height). */
export const MIN_RATIO = 4 / 5;
export const MAX_RATIO = 1.91;

export function isAllowedRatio(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const r = width / height;
  return r >= MIN_RATIO - 1e-9 && r <= MAX_RATIO + 1e-9;
}

// ---------------------------------------------------------------- caption

const HASHTAG = /(^|[^\p{L}\p{N}_&#])#([\p{L}\p{N}_]*[\p{L}_][\p{L}\p{N}_]*)/gu;
const MENTION = /(^|[^\p{L}\p{N}_.@])@([A-Za-z0-9._]{1,30})/gu;

export function countHashtags(caption: string): number {
  return [...caption.matchAll(HASHTAG)].length;
}

export function countMentions(caption: string): number {
  return [...caption.matchAll(MENTION)].length;
}

/** Characters as Instagram counts them (code points, so an emoji is one). */
export function captionLength(caption: string): number {
  return [...caption].length;
}

export interface CaptionStats {
  length: number;
  hashtags: number;
  mentions: number;
  problems: string[];
}

export function captionStats(caption: string): CaptionStats {
  const length = captionLength(caption);
  const hashtags = countHashtags(caption);
  const mentions = countMentions(caption);
  const problems: string[] = [];
  if (length > MAX_CAPTION) problems.push(`The caption is ${length - MAX_CAPTION} characters over Instagram's ${MAX_CAPTION.toLocaleString("en-US")}.`);
  if (hashtags > MAX_HASHTAGS) problems.push(`Instagram allows ${MAX_HASHTAGS} hashtags; this caption has ${hashtags}.`);
  if (mentions > MAX_MENTIONS) problems.push(`Instagram allows ${MAX_MENTIONS} @ tags; this caption has ${mentions}.`);
  return { length, hashtags, mentions, problems };
}

/**
 * The caption as the feed shows it before "more": at most CAPTION_PREVIEW_CHARS characters and two lines, cut at a
 * word boundary. `truncated` says whether "… more" follows.
 */
export function truncateCaption(
  caption: string,
  maxChars = CAPTION_PREVIEW_CHARS,
  maxLines = CAPTION_PREVIEW_LINES,
): { text: string; truncated: boolean } {
  const text = caption.replace(/\s+$/u, "");
  const chars = [...text];
  const lines = text.split("\n");
  if (chars.length <= maxChars && lines.length <= maxLines) return { text, truncated: false };
  // The end of the allowed lines, then the character budget.
  let cut = lines.length > maxLines ? [...lines.slice(0, maxLines).join("\n")].length : chars.length;
  cut = Math.min(cut, maxChars);
  let head = chars.slice(0, cut).join("");
  // Do not split a word when there is a space reasonably close to the cut.
  if (cut < chars.length && /\S/u.test(chars[cut] ?? "")) {
    const space = head.search(/\s\S*$/u);
    if (space > cut * 0.6) head = head.slice(0, space);
  }
  // Trailing punctuation is dropped before the ellipsis so "lands,… more" reads "lands… more".
  return { text: head.replace(/[\s,;:–—-]+$/u, ""), truncated: true };
}

// ---------------------------------------------------------------- crop maths

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The largest crop of `ratio` that fits the image, scaled by 1/zoom, centred on (cx, cy) and kept inside. */
export function cropAround(width: number, height: number, ratio: CropRatio, zoom = 1, cx = 0.5, cy = 0.5): Crop {
  const r = RATIO_VALUE[ratio];
  const imageRatio = width / height;
  // Full-size crop as fractions: one side spans the whole image.
  let w = imageRatio > r ? r / imageRatio : 1;
  let h = imageRatio > r ? 1 : imageRatio / r;
  const z = clamp(zoom, 1, 8);
  w /= z;
  h /= z;
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

/** Zoom of a crop relative to the largest possible one for its ratio (1 = as large as it gets). */
export function cropZoom(width: number, height: number, ratio: CropRatio, crop: Crop): number {
  const full = cropAround(width, height, ratio);
  return crop.w > 0 ? clamp(full.w / crop.w, 1, 8) : 1;
}

/**
 * Any stored or submitted crop made safe for `ratio`: keeps its centre and zoom, fixes the shape to the ratio
 * and moves it inside the image. Missing or broken crops become the centred full crop.
 */
export function normalizeCrop(width: number, height: number, ratio: CropRatio, crop: Partial<Crop> | null | undefined): Crop {
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!crop || !ok(crop.x) || !ok(crop.y) || !ok(crop.w) || !ok(crop.h) || crop.w <= 0 || crop.h <= 0) {
    return cropAround(width, height, ratio);
  }
  const full = cropAround(width, height, ratio);
  // The smaller of the two shrink factors: a full-size crop of another ratio stays full-size in this one.
  const zoom = clamp(Math.min(full.w / crop.w, full.h / crop.h), 1, 8);
  return cropAround(width, height, ratio, zoom, crop.x + crop.w / 2, crop.y + crop.h / 2);
}

/** Moves a crop by fractions of the image, kept inside. */
export function moveCrop(crop: Crop, dx: number, dy: number): Crop {
  return { ...crop, x: clamp(crop.x + dx, 0, 1 - crop.w), y: clamp(crop.y + dy, 0, 1 - crop.h) };
}

/**
 * The crop in source pixels with exactly the ratio's output shape after resizing. Width and height are whole
 * pixels inside the image.
 */
export function pixelRect(width: number, height: number, ratio: CropRatio, crop: Crop): { left: number; top: number; width: number; height: number } {
  const c = normalizeCrop(width, height, ratio, crop);
  const r = RATIO_VALUE[ratio];
  let w = Math.max(1, Math.round(c.w * width));
  let h = Math.max(1, Math.round(w / r));
  if (h > height) {
    h = height;
    w = Math.max(1, Math.min(width, Math.round(h * r)));
  }
  const left = clamp(Math.round(c.x * width), 0, width - w);
  const top = clamp(Math.round(c.y * height), 0, height - h);
  return { left, top, width: w, height: h };
}

/** True when the crop has fewer source pixels across than the output: it will be enlarged and may look soft. */
export function isLowResolution(width: number, height: number, ratio: CropRatio, crop: Crop): boolean {
  return pixelRect(width, height, ratio, crop).width < OUTPUT_SIZE[ratio].width * 0.75;
}

/**
 * CSS for showing a crop inside a box of the crop's ratio: the whole image is drawn larger and shifted so exactly
 * the crop fills the box. Percentages are of the box.
 */
export function cropStyle(crop: Crop): { width: string; height: string; left: string; top: string } {
  const pct = (n: number) => `${(n * 100 || 0).toFixed(4)}%`;
  return { width: pct(1 / crop.w), height: pct(1 / crop.h), left: pct(-crop.x / crop.w), top: pct(-crop.y / crop.h) };
}

/**
 * How a post of `ratio` sits in a profile grid tile (3:4, centre-cropped): the post's box as a share of the tile.
 * Every allowed ratio is wider than 3:4, so the full height shows and the sides are trimmed.
 */
export function gridPlacement(ratio: CropRatio): { width: string; left: string; hiddenShare: number } {
  const r = RATIO_VALUE[ratio];
  const widthShare = r / GRID_TILE_RATIO; // post width relative to tile width, at full tile height
  return {
    width: `${(widthShare * 100).toFixed(4)}%`,
    left: `${(((1 - widthShare) / 2) * 100).toFixed(4)}%`,
    hiddenShare: 1 - 1 / widthShare,
  };
}

// ---------------------------------------------------------------- readiness

export interface ReadinessInput {
  format: PostFormat;
  caption: string;
  media: Pick<MediaRow, "kind">[];
}

/** Everything that stops a post from being scheduled or published, as plain sentences. Empty means ready. */
export function postProblems({ format, caption, media }: ReadinessInput): string[] {
  const problems: string[] = [];
  if (format === "reel") problems.push("Reels can't be published from the hub yet. Choose a feed photo or a carousel.");
  if (media.some((m) => m.kind !== "image")) problems.push("Only photos can be published from the hub for now.");
  if (format === "feed") {
    if (media.length === 0) problems.push("Add a photo.");
    if (media.length > 1) problems.push("A feed photo has one image. Switch to carousel to post several.");
  }
  if (format === "carousel") {
    if (media.length < MIN_CAROUSEL) problems.push(`A carousel needs at least ${MIN_CAROUSEL} photos.`);
    if (media.length > MAX_CAROUSEL) problems.push(`A carousel can have up to ${MAX_CAROUSEL} photos.`);
  }
  problems.push(...captionStats(caption).problems);
  return problems;
}

/** The most images a post of this format can hold. */
export function maxMedia(format: PostFormat): number {
  return format === "carousel" ? MAX_CAROUSEL : 1;
}
