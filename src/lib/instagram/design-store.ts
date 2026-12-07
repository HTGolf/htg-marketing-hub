/**
 * Server side of the slide designer: design assets in the instagram-media bucket, the saved design on a media row,
 * and saved templates. Server only.
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { EXTENSION, sniffImageType, type AllowedImageType } from "@/lib/photos";
import type { ServerSupabase } from "@/lib/supabase/server";
import { designPaths, designSchema, isDesignPathFor, parseDesign, type Design, type ImageSrc } from "./design";
import { MAX_SOURCE_BYTES } from "./rules";
import { INSTAGRAM_BUCKET, type CropRatio } from "./types";

export const DESIGN_SETUP_MESSAGE = "The slide designer isn't set up yet. Run migration 0012 in Supabase.";
/** Signed links in the designer last an hour: a design session can be long, and images are loaded once. */
export const DESIGN_URL_TTL = 60 * 60;
export const MAX_TEMPLATES = 200;

export class DesignMissingError extends Error {
  constructor() {
    super(DESIGN_SETUP_MESSAGE);
    this.name = "DesignMissingError";
  }
}

/** PostgREST says one of these when migration 0012 has not been run. */
export function isMissingDesign(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /instagram_design_templates|column .*design/.test(error.message ?? "")
  );
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function newAssetPath(postId: string, type: AllowedImageType, id: string = randomUUID()): string {
  return `${postId}/assets/${id}.${EXTENSION[type]}`;
}

export function templateAssetPath(templateId: string, type: AllowedImageType, id: string = randomUUID()): string {
  return `templates/${templateId}/${id}.${EXTENSION[type]}`;
}

/** True when `path` is an asset path this server would hand out for this post (uploads land here). */
export function isOwnAssetPath(postId: string, path: string): boolean {
  const m = new RegExp(`^(${UUID})/assets/${UUID}\\.(jpg|png|webp)$`).exec(path);
  return Boolean(m && m[1] === postId.toLowerCase());
}

/** Photos, logos and textures for a design: JPG, PNG or WebP, at least 16 px. Returns the displayed size. */
export async function inspectAsset(bytes: Uint8Array): Promise<{ ok: true; type: AllowedImageType; width: number; height: number } | { ok: false; error: string }> {
  if (!bytes.length) return { ok: false, error: "The file is empty." };
  if (bytes.length > MAX_SOURCE_BYTES) return { ok: false, error: "Images can be up to 15 MB." };
  const type = sniffImageType(bytes);
  if (!type) return { ok: false, error: "That file isn't a JPG, PNG or WebP image." };
  try {
    const meta = await sharp(bytes, { failOn: "error" }).metadata();
    const width = meta.autoOrient?.width ?? meta.width;
    const height = meta.autoOrient?.height ?? meta.height;
    if (!width || !height) return { ok: false, error: "That image couldn't be read." };
    if (width < 16 || height < 16) return { ok: false, error: "That image is too small." };
    return { ok: true, type, width, height };
  } catch {
    return { ok: false, error: "That image couldn't be read." };
  }
}

/**
 * Stores an asset for a design. Images are stored upright (EXIF orientation applied) so the canvas, which may or
 * may not honour EXIF, draws them the same way everywhere.
 */
export async function storeAsset(db: ServerSupabase, path: string, bytes: Uint8Array): Promise<ImageSrc | { error: string }> {
  const check = await inspectAsset(bytes);
  if (!check.ok) return { error: check.error };
  let out: Buffer = Buffer.from(bytes);
  try {
    const meta = await sharp(bytes).metadata();
    if (meta.orientation && meta.orientation !== 1) out = await sharp(bytes).rotate().toBuffer();
  } catch {
    return { error: "That image couldn't be read." };
  }
  const { error } = await db.storage.from(INSTAGRAM_BUCKET).upload(path, out, { contentType: check.type, upsert: true });
  if (error) return { error: "The image couldn't be saved." };
  return { path, width: check.width, height: check.height };
}

export async function downloadFrom(db: ServerSupabase, bucket: string, path: string): Promise<Uint8Array | null> {
  const { data, error } = await db.storage.from(bucket).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

/** Checks a design from the browser: the shape, and that every image is one this post may use. */
export function checkDesign(postId: string, value: unknown): { ok: true; design: Design } | { ok: false; error: string } {
  const parsed = designSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: "That design couldn't be read." };
  if (designPaths(parsed.data).some((p) => !isDesignPathFor(postId, p))) return { ok: false, error: "That design uses an image from somewhere else." };
  return { ok: true, design: parsed.data };
}

/** The saved design of one photo of this post, or null. Throws DesignMissingError before migration 0012. */
export async function loadMediaDesign(db: ServerSupabase, postId: string, mediaId: string): Promise<Design | null> {
  const { data, error } = await db.from("instagram_post_media").select("id,design").eq("id", mediaId).eq("post_id", postId).maybeSingle();
  if (error) {
    if (isMissingDesign(error)) throw new DesignMissingError();
    throw new Error("Couldn't load the design.");
  }
  return data ? parseDesign((data as { design: unknown }).design) : null;
}

export interface TemplateRow {
  id: string;
  name: string;
  crop_ratio: CropRatio;
  design: unknown;
  created_by_name: string | null;
  created_at: string;
}

export interface TemplateView {
  id: string;
  name: string;
  ratio: CropRatio;
  design: Design;
  createdByName: string | null;
  createdAt: string;
}

/** Saved templates, newest first. Before migration 0012: none, and `missing` says so. */
export async function listTemplates(db: ServerSupabase): Promise<{ templates: TemplateView[]; missing: boolean }> {
  const { data, error } = await db
    .from("instagram_design_templates")
    .select("id,name,crop_ratio,design,created_by_name,created_at")
    .order("created_at", { ascending: false })
    .limit(MAX_TEMPLATES);
  if (error) return { templates: [], missing: isMissingDesign(error) };
  const templates: TemplateView[] = [];
  for (const r of (data ?? []) as TemplateRow[]) {
    const design = parseDesign(r.design);
    if (design) templates.push({ id: r.id, name: r.name, ratio: r.crop_ratio, design, createdByName: r.created_by_name, createdAt: r.created_at });
  }
  return { templates, missing: false };
}

export async function signDesignPaths(db: ServerSupabase, paths: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return {};
  const { data } = await db.storage.from(INSTAGRAM_BUCKET).createSignedUrls(unique, DESIGN_URL_TTL);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}
