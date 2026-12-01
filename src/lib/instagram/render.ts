/**
 * Server-side image work for Instagram: reading an original's size, and rendering the exact JPEG Instagram
 * receives (EXIF orientation applied, cropped to the chosen ratio, 1080 px wide, sRGB, no metadata).
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { sniffImageType, type AllowedImageType } from "@/lib/photos";
import { MAX_FINAL_BYTES, MAX_SOURCE_BYTES, OUTPUT_SIZE, pixelRect } from "./rules";
import type { Crop, CropRatio } from "./types";

export type SourceCheck = { ok: true; type: AllowedImageType; width: number; height: number } | { ok: false; error: string };

/** Checks an uploaded original by content (JPG, PNG or WebP, size) and reads its displayed size. */
export async function inspectSource(bytes: Uint8Array): Promise<SourceCheck> {
  if (bytes.length === 0) return { ok: false, error: "The file is empty." };
  if (bytes.length > MAX_SOURCE_BYTES) return { ok: false, error: "Photos can be up to 15 MB." };
  const type = sniffImageType(bytes);
  if (!type) return { ok: false, error: "That file isn't a JPG, PNG or WebP image." };
  try {
    const meta = await sharp(bytes, { failOn: "error" }).metadata();
    const width = meta.autoOrient?.width ?? meta.width;
    const height = meta.autoOrient?.height ?? meta.height;
    if (!width || !height) return { ok: false, error: "That image couldn't be read." };
    if (width < 320 || height < 320) return { ok: false, error: "That image is too small for Instagram (at least 320 px on each side)." };
    return { ok: true, type, width, height };
  } catch {
    return { ok: false, error: "That image couldn't be read." };
  }
}

/** Renders the final JPEG. The crop is in fractions of the oriented image, so the result matches the preview. */
export async function renderFinal(bytes: Uint8Array, ratio: CropRatio, crop: Crop): Promise<Buffer> {
  const oriented = sharp(bytes, { failOn: "error", autoOrient: true });
  const meta = await oriented.metadata();
  const width = meta.autoOrient?.width ?? meta.width ?? 0;
  const height = meta.autoOrient?.height ?? meta.height ?? 0;
  if (!width || !height) throw new Error("unreadable image");
  const rect = pixelRect(width, height, ratio, crop);
  const out = OUTPUT_SIZE[ratio];
  let quality = 90;
  for (;;) {
    const buf = await sharp(bytes, { failOn: "error", autoOrient: true })
      .extract(rect)
      .resize({ width: out.width, height: out.height, fit: "fill" })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:4:4" })
      .toBuffer();
    if (buf.length <= MAX_FINAL_BYTES || quality <= 60) return buf;
    quality -= 10;
  }
}

/** A cache key for a rendered final: the original, the ratio and the crop to 4 decimals. */
export function finalKey(sourcePath: string, ratio: CropRatio, crop: Crop): string {
  const r = (n: number) => n.toFixed(4);
  return createHash("sha256").update(`v1|${sourcePath}|${ratio}|${r(crop.x)},${r(crop.y)},${r(crop.w)},${r(crop.h)}`).digest("hex");
}
