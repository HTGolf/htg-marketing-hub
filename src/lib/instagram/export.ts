/**
 * Names for "Download for Instagram": a folder per post with 01.jpg, 02.jpg… (the exact JPEGs Instagram would get)
 * and caption.txt. Pure, so it is unit tested.
 */
import type { CropRatio, PostRow } from "./types";
import { OUTPUT_SIZE } from "./rules";

/** "htg-instagram-2026-12-03-spin-you-can-trust" from the post's date and caption. ASCII only, safe everywhere. */
export function exportBaseName(post: Pick<PostRow, "caption" | "created_at" | "scheduled_at">): string {
  const day = (post.scheduled_at ?? post.created_at ?? "").slice(0, 10) || "post";
  const words = post.caption
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[#@]\S+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .join("-")
    .slice(0, 40)
    .replace(/-+$/, "");
  return ["htg-instagram", day, words].filter(Boolean).join("-");
}

/** "01.jpg"… in posting order. */
export function slideFileName(index: number): string {
  return `${String(index + 1).padStart(2, "0")}.jpg`;
}

/** caption.txt: the caption exactly as it will be posted, with Windows-friendly line endings left to the reader. */
export function captionFile(caption: string): string {
  return caption.endsWith("\n") || caption === "" ? caption : `${caption}\n`;
}

/** "4:5, 1080 × 1350" for the export panel. */
export function exportSizeLabel(ratio: CropRatio): string {
  const s = OUTPUT_SIZE[ratio];
  return `${s.width} × ${s.height} px`;
}

/** A Content-Disposition value with an ASCII fallback. */
export function attachment(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
