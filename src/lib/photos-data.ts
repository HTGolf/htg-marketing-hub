/**
 * Server-side reads and writes for item_photos and the private item-photos bucket.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { ServerSupabase } from "@/lib/supabase/server";
import {
  PHOTO_BUCKET,
  PLANNER_LONG_EDGE,
  SIGNED_URL_TTL,
  fitWithin,
  selectPlannerPhotos,
  sniffImageType,
  type AllowedImageType,
  type ItemPhoto,
  type PhotoView,
} from "@/lib/photos";

export const PHOTO_COLUMNS =
  "id,item_id,storage_path,caption,tag,source,prompt,width,height,status,provider,provider_job_id,usage_id,error,created_by,created_at";

export const PHOTOS_SETUP_MESSAGE = "Reference photos aren't set up yet. Run migration 0004 in Supabase.";

/** PostgREST says this when migration 0004 has not been run. */
export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01" || /item_photos/.test(error.message ?? "");
}

export type PhotoRowsResult = { ok: true; rows: ItemPhoto[] } | { ok: false; missing: boolean; message: string };

export async function loadPhotoRows(supabase: ServerSupabase, itemId: string): Promise<PhotoRowsResult> {
  const { data, error } = await supabase
    .from("item_photos")
    .select(PHOTO_COLUMNS)
    .eq("item_id", itemId)
    .order("created_at", { ascending: false });
  if (error) return { ok: false, missing: isMissingTable(error), message: "Couldn't load the reference photos." };
  return { ok: true, rows: (data ?? []) as ItemPhoto[] };
}

/** Rows for the browser, each with a short-lived signed URL. */
export async function toPhotoViews(supabase: ServerSupabase, rows: ItemPhoto[], userId: string | null): Promise<PhotoView[]> {
  const paths = rows.map((r) => r.storage_path).filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, SIGNED_URL_TTL);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  }
  return rows.map((r) => ({
    id: r.id,
    caption: r.caption ?? "",
    tag: r.tag,
    source: r.source,
    prompt: r.prompt,
    width: r.width,
    height: r.height,
    status: r.status,
    error: r.error,
    url: r.storage_path ? (urls.get(r.storage_path) ?? null) : null,
    mine: Boolean(userId && r.created_by === userId),
    created_at: r.created_at,
  }));
}

export type PhotoListResult = { ok: true; photos: PhotoView[] } | { ok: false; missing: boolean; message: string };

export async function listPhotos(supabase: ServerSupabase, itemId: string, userId: string | null): Promise<PhotoListResult> {
  const loaded = await loadPhotoRows(supabase, itemId);
  if (!loaded.ok) return loaded;
  return { ok: true, photos: await toPhotoViews(supabase, loaded.rows, userId) };
}

type Sharp = (typeof import("sharp"))["default"];
let sharpModule: Sharp | null | undefined;
async function loadSharp(): Promise<Sharp | null> {
  if (sharpModule !== undefined) return sharpModule;
  try {
    const mod = await import("sharp");
    sharpModule = mod.default;
  } catch {
    sharpModule = null;
  }
  return sharpModule;
}

/** Width and height of an image, or nulls when they can't be read. */
export async function imageSize(bytes: Uint8Array): Promise<{ width: number | null; height: number | null }> {
  const sharp = await loadSharp();
  if (!sharp) return { width: null, height: null };
  try {
    const meta = await sharp(bytes).metadata();
    return { width: meta.width ?? null, height: meta.height ?? null };
  } catch {
    return { width: null, height: null };
  }
}

/** Without sharp, originals are sent only under this size (base64 grows it by a third). */
const UNRESIZED_LIMIT = 1.5 * 1024 * 1024;

/** A copy at most PLANNER_LONG_EDGE on the long edge, as JPEG, to keep image tokens low. */
export async function plannerCopy(bytes: Uint8Array): Promise<{ data: string; mediaType: AllowedImageType } | null> {
  const sharp = await loadSharp();
  if (sharp) {
    try {
      const img = sharp(bytes, { failOn: "error" }).rotate();
      const meta = await img.metadata();
      const { width, height } = fitWithin(meta.width ?? PLANNER_LONG_EDGE, meta.height ?? PLANNER_LONG_EDGE);
      const out = await img
        .resize({ width, height, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 78, mozjpeg: true })
        .toBuffer();
      return { data: out.toString("base64"), mediaType: "image/jpeg" };
    } catch {
      return null;
    }
  }
  const type = sniffImageType(bytes);
  if (!type || bytes.length > UNRESIZED_LIMIT) return null;
  return { data: Buffer.from(bytes).toString("base64"), mediaType: type };
}

/**
 * Up to six reference photos as image blocks for the planner, each labelled with its tag and caption.
 * Any photo that can't be read is skipped; a missing table or bucket simply means no photos.
 */
export async function plannerPhotoBlocks(supabase: ServerSupabase, itemId: string): Promise<Anthropic.ContentBlockParam[]> {
  const loaded = await loadPhotoRows(supabase, itemId).catch(() => null);
  if (!loaded || !loaded.ok) return [];
  const chosen = selectPlannerPhotos(loaded.rows);
  const copies = await Promise.all(
    chosen.map(async (p) => {
      try {
        const { data, error } = await supabase.storage.from(PHOTO_BUCKET).download(p.storage_path!);
        if (error || !data) return null;
        const copy = await plannerCopy(new Uint8Array(await data.arrayBuffer()));
        return copy ? { photo: p, copy } : null;
      } catch {
        return null;
      }
    }),
  );
  const blocks: Anthropic.ContentBlockParam[] = [];
  let n = 0;
  for (const c of copies) {
    if (!c) continue;
    n += 1;
    const label = `Reference ${n} [${c.photo.tag}${c.photo.source === "generated" ? ", AI example" : ""}]: ${c.photo.caption.trim() || "(no caption)"}`;
    blocks.push({ type: "text", text: label });
    blocks.push({ type: "image", source: { type: "base64", media_type: c.copy.mediaType, data: c.copy.data } });
  }
  return blocks;
}
