/**
 * Reference photos on an item: limits, upload validation by content, storage paths, which photos the
 * planner sees, and Google Images links. Pure (no network or database), so it is unit tested directly.
 */

export const PHOTO_BUCKET = "item-photos";
export const PHOTO_TAGS = ["Look and feel", "Location", "Talent and wardrobe", "Product", "Shot idea"] as const;
export type PhotoTag = (typeof PHOTO_TAGS)[number];
export const DEFAULT_PHOTO_TAG: PhotoTag = "Look and feel";

export const MAX_PHOTOS_PER_ITEM = 12;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_CAPTION = 300;
/** Signed display URLs live this long (seconds). */
export const SIGNED_URL_TTL = 15 * 60;
/** Photos sent to the planner with each generation. */
export const PLANNER_PHOTO_LIMIT = 6;
/** Long edge the planner's copies are scaled down to. */
export const PLANNER_LONG_EDGE = 1024;

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

export const EXTENSION: Record<AllowedImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type PhotoSource = "upload" | "generated";
export type PhotoStatus = "ready" | "generating" | "failed";

export interface ItemPhoto {
  id: string;
  item_id: string;
  storage_path: string | null;
  caption: string;
  tag: PhotoTag;
  source: PhotoSource;
  prompt: string | null;
  width: number | null;
  height: number | null;
  status: PhotoStatus;
  provider: string | null;
  provider_job_id: string | null;
  usage_id: string | null;
  error: string | null;
  created_by: string | null;
  created_at: string;
}

/** What the browser gets: no provider job ids or usage ids. */
export interface PhotoView {
  id: string;
  caption: string;
  tag: PhotoTag;
  source: PhotoSource;
  prompt: string | null;
  width: number | null;
  height: number | null;
  status: PhotoStatus;
  error: string | null;
  url: string | null;
  mine: boolean;
  created_at: string;
}

export function isPhotoTag(v: unknown): v is PhotoTag {
  return typeof v === "string" && (PHOTO_TAGS as readonly string[]).includes(v);
}

/**
 * Detects JPEG, PNG or WebP from the first bytes. Anything else (SVG, GIF, HEIC, HTML pretending to be an
 * image) returns null.
 */
export function sniffImageType(bytes: Uint8Array): AllowedImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

export type Check = { ok: true } | { ok: false; error: string };

const MB = (n: number) => `${Math.round(n / (1024 * 1024))} MB`;

/** Checks a file the browser is about to upload, before any bytes move (name and type are only hints). */
export function checkDeclaredFile(file: { name: string; type: string; size: number }): Check {
  if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, error: `${file.name || "This file"} isn't a JPG, PNG or WebP image.` };
  }
  if (file.size <= 0) return { ok: false, error: `${file.name || "This file"} is empty.` };
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, error: `${file.name || "This file"} is over ${MB(MAX_PHOTO_BYTES)}.` };
  return { ok: true };
}

/** Checks uploaded bytes on the server: real image type by content, and size. */
export function checkUploadedBytes(bytes: Uint8Array): { ok: true; type: AllowedImageType } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: "The file is empty." };
  if (bytes.length > MAX_PHOTO_BYTES) return { ok: false, error: `Photos can be up to ${MB(MAX_PHOTO_BYTES)}.` };
  const type = sniffImageType(bytes);
  if (!type) return { ok: false, error: "That file isn't a JPG, PNG or WebP image." };
  return { ok: true, type };
}

/** How many more photos fit on an item, counting ones still generating. */
export function remainingSlots(existing: number): number {
  return Math.max(0, MAX_PHOTOS_PER_ITEM - existing);
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH_RE = new RegExp(`^(${UUID})/(${UUID})\\.(jpg|png|webp)$`);

/** A fresh storage path. File names from the browser are never used. */
export function newStoragePath(itemId: string, type: AllowedImageType, id: string = crypto.randomUUID()): string {
  return `${itemId}/${id}.${EXTENSION[type]}`;
}

/** True when a path is one this app would generate for this item. */
export function isOwnStoragePath(itemId: string, path: string): boolean {
  const m = PATH_RE.exec(path);
  return Boolean(m && m[1] === itemId.toLowerCase());
}

/**
 * Up to `limit` ready photos for the planner: the newest photo of each tag first (so every kind of
 * direction is represented), then the next newest of each tag, and so on.
 */
export function selectPlannerPhotos<T extends Pick<ItemPhoto, "tag" | "created_at" | "status" | "storage_path">>(
  photos: T[],
  limit = PLANNER_PHOTO_LIMIT,
): T[] {
  const ready = photos
    .filter((p) => p.status === "ready" && p.storage_path)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const byTag = new Map<string, T[]>();
  for (const p of ready) {
    const list = byTag.get(p.tag) ?? [];
    list.push(p);
    byTag.set(p.tag, list);
  }
  // Tags are visited in the order of their newest photo.
  const queues = [...byTag.values()];
  const out: T[] = [];
  for (let round = 0; out.length < limit; round++) {
    let added = false;
    for (const q of queues) {
      if (round < q.length && out.length < limit) {
        out.push(q[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

/** Scaled size so the long edge is at most `max`, keeping the aspect ratio. */
export function fitWithin(width: number, height: number, max = PLANNER_LONG_EDGE): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= max || long === 0) return { width, height };
  const k = max / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** A Google Images search link. The query is URL-encoded; nothing is fetched by the server. */
export function googleImagesUrl(query: string): string {
  const q = query.replace(/\s+/g, " ").trim();
  return `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`;
}
