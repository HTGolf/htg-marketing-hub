/**
 * The Higgsfield library: every AI image and video the team keeps, in one place. Pure (no network or database),
 * so it is unit tested directly.
 *
 * Two sources feed it: the AI example images in item_photos (source 'generated', bucket item-photos), and
 * media_assets (bucket media-library), which holds what the team adds by upload or from a Higgsfield link.
 */
import { sniffImageType } from "@/lib/photos";

export const LIBRARY_BUCKET = "media-library";
/** Matches the bucket's file_size_limit in migration 0011. */
export const MAX_LIBRARY_BYTES = 50 * 1024 * 1024;
/** Links pasted in one go. */
export const MAX_LINKS = 20;
/** Files picked in one go. */
export const MAX_UPLOADS = 20;
export const MAX_TITLE = 200;
/** Assets per page of the library. */
export const LIBRARY_PAGE_SIZE = 60;

export const LIBRARY_TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime", "video/webm"] as const;
export type LibraryType = (typeof LIBRARY_TYPES)[number];
export type LibraryKind = "image" | "video";

export const LIBRARY_EXTENSION: Record<LibraryType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

export const LIBRARY_SETUP_MESSAGE = "Adding to the library isn't set up yet. Run migration 0011 in Supabase.";

/**
 * Higgsfield's own result hosts. The API serves results from higgsfield.ai hosts; the website and its apps serve
 * them from these CloudFront distributions (seen on real results, 2026-12-02). HIGGSFIELD_RESULT_HOSTS adds more.
 */
export const HIGGSFIELD_LINK_HOSTS = ["higgsfield.ai", "d8j0ntlcm91z4.cloudfront.net", "d2ol7oe51mr4n9.cloudfront.net"];

export function kindOf(type: string): LibraryKind {
  return type.startsWith("video/") ? "video" : "image";
}

export function isLibraryType(v: unknown): v is LibraryType {
  return typeof v === "string" && (LIBRARY_TYPES as readonly string[]).includes(v);
}

/** JPEG, PNG, WebP, MP4, MOV or WebM by content. Anything else returns null. */
export function sniffLibraryType(bytes: Uint8Array): LibraryType | null {
  const image = sniffImageType(bytes);
  if (image) return image;
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  // ISO base media (MP4 and QuickTime): a box size, then "ftyp", then the major brand.
  if (bytes.length >= 12 && ascii(4, 8) === "ftyp") return ascii(8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
  // Older QuickTime files can open with other atoms.
  if (bytes.length >= 8 && ["moov", "mdat", "wide", "free", "skip"].includes(ascii(4, 8))) return "video/quicktime";
  // Matroska / WebM: the EBML magic number.
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  return null;
}

export type Check = { ok: true } | { ok: false; error: string };
const MB = (n: number) => `${Math.round(n / (1024 * 1024))} MB`;

/** Checks a file the browser is about to upload, before any bytes move (name and type are only hints). */
export function checkDeclaredLibraryFile(file: { name: string; type: string; size: number }): Check {
  const name = file.name || "This file";
  if (!isLibraryType(file.type)) return { ok: false, error: `${name} isn't a JPG, PNG, WebP, MP4, MOV or WebM file.` };
  if (file.size <= 0) return { ok: false, error: `${name} is empty.` };
  if (file.size > MAX_LIBRARY_BYTES) return { ok: false, error: `${name} is over ${MB(MAX_LIBRARY_BYTES)}.` };
  return { ok: true };
}

/** Checks bytes on the server: real type by content, and size. */
export function checkLibraryBytes(bytes: Uint8Array): { ok: true; type: LibraryType } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: "The file is empty." };
  if (bytes.length > MAX_LIBRARY_BYTES) return { ok: false, error: `Files can be up to ${MB(MAX_LIBRARY_BYTES)}.` };
  const type = sniffLibraryType(bytes);
  if (!type) return { ok: false, error: "That file isn't a JPG, PNG, WebP, MP4, MOV or WebM." };
  return { ok: true, type };
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH_RE = new RegExp(`^${UUID}\\.(jpg|png|webp|mp4|mov|webm)$`);

/** A fresh storage path. File names from the browser are never used. */
export function newLibraryPath(type: LibraryType, id: string = crypto.randomUUID()): string {
  return `${id}.${LIBRARY_EXTENSION[type]}`;
}

/** True when a path is one this app would generate, with the extension of the declared type. */
export function isOwnLibraryPath(path: string, type?: LibraryType): boolean {
  if (!PATH_RE.test(path)) return false;
  return type ? path.endsWith(`.${LIBRARY_EXTENSION[type]}`) : true;
}

/** Normalizes extra hosts from HIGGSFIELD_RESULT_HOSTS ("*.cdn.example.com, other.net"). */
export function extraHosts(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/^\*?\./, ""))
    .filter(Boolean);
}

/**
 * A pasted link the server may download from: https, no credentials, on a Higgsfield result host. The configured
 * Higgsfield API base URL's own origin is also allowed (that is how the e2e mock serves files).
 */
export function parseHiggsfieldLink(raw: string, opts: { extra?: string[]; baseUrl?: string } = {}): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (opts.baseUrl) {
    try {
      if (url.origin === new URL(opts.baseUrl).origin) return url;
    } catch {
      // fall through
    }
  }
  if (url.protocol !== "https:" || (url.port && url.port !== "443")) return null;
  const host = url.hostname.toLowerCase();
  const hosts = [...HIGGSFIELD_LINK_HOSTS, ...(opts.extra ?? [])];
  return hosts.some((h) => host === h || host.endsWith(`.${h}`)) ? url : null;
}

/** Splits pasted text into candidate links: one per line, or separated by spaces or commas. */
export function splitLinks(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
}

/** A readable title from a link's file name, e.g. "hf_20261202_043856_ad6f….png" → "hf_20261202_043856_ad6f…". */
export function titleFromLink(url: URL): string {
  const last = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
  return last.replace(/\.[a-z0-9]{2,5}$/i, "").slice(0, MAX_TITLE);
}

/** One asset as the browser sees it. `ref` says which table it lives in; no storage paths or provider ids. */
export interface LibraryAsset {
  /** "photo:<uuid>" for an AI example on an item, "asset:<uuid>" for one added to the library. */
  ref: string;
  kind: LibraryKind;
  origin: "example" | "upload" | "link";
  title: string;
  prompt: string | null;
  width: number | null;
  height: number | null;
  sizeBytes: number | null;
  item: { id: string; title: string } | null;
  url: string | null;
  /** Suggested file name for downloads and zips. */
  fileName: string;
  /** Only the person who added an asset can delete it (the same rule as reference photos). */
  canDelete: boolean;
  /** True when deleting also removes Higgsfield's copy. */
  onHiggsfield: boolean;
  created_at: string;
}

export type LibraryRef = { table: "photo" | "asset"; id: string };

export function parseRef(ref: string): LibraryRef | null {
  const m = new RegExp(`^(photo|asset):(${UUID})$`).exec(ref);
  return m ? { table: m[1] as "photo" | "asset", id: m[2] } : null;
}

/** A safe download file name: the title (or a fallback), with the real extension. */
export function downloadName(title: string, path: string, fallback: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const base =
    title
      .normalize("NFKD")
      .replace(/[^\w\s.-]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || fallback;
  return /^[a-z0-9]{2,5}$/.test(ext) ? `${base}.${ext}` : base;
}

/** Unique names inside a zip: a second "Sunset.mp4" becomes "Sunset (2).mp4". */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const key = n.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 1) return n;
    const dot = n.lastIndexOf(".");
    return dot > 0 ? `${n.slice(0, dot)} (${count})${n.slice(dot)}` : `${n} (${count})`;
  });
}

export type LibraryFilter = "all" | "image" | "video";

export function parseFilter(v: unknown): LibraryFilter {
  return v === "image" || v === "video" ? v : "all";
}

/** Newest first across both sources. */
export function sortNewest<T extends { created_at: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}
