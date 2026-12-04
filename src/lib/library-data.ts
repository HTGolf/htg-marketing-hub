/**
 * Server-side reads and writes for the Higgsfield library: AI example images from item_photos, and media_assets
 * (the media-library bucket). See src/lib/library.ts for the pure parts.
 */
import type { ServerSupabase } from "@/lib/supabase/server";
import { PHOTO_BUCKET, SIGNED_URL_TTL } from "@/lib/photos";
import { imageSize, isMissingTable } from "@/lib/photos-data";
import { deleteHiggsfieldRequest, isHiggsfieldConfigured, readHiggsfieldConfig } from "@/lib/images/higgsfield";
import {
  LIBRARY_BUCKET,
  MAX_LIBRARY_BYTES,
  checkLibraryBytes,
  downloadName,
  extraHosts,
  kindOf,
  newLibraryPath,
  parseHiggsfieldLink,
  sortNewest,
  titleFromLink,
  type LibraryAsset,
  type LibraryFilter,
  type LibraryRef,
  type LibraryType,
} from "@/lib/library";

type Env = Record<string, string | undefined>;

/** Rows read per source. The page says when there are more. */
export const LIBRARY_LIMIT = 300;

export const ASSET_COLUMNS =
  "id,kind,origin,storage_path,content_type,size_bytes,title,prompt,width,height,item_id,provider_request_id,created_by,created_at";
const EXAMPLE_COLUMNS = "id,item_id,storage_path,caption,prompt,width,height,provider,provider_job_id,created_by,created_at";

export interface AssetRow {
  id: string;
  kind: "image" | "video";
  origin: "upload" | "link";
  storage_path: string;
  content_type: LibraryType;
  size_bytes: number;
  title: string;
  prompt: string | null;
  width: number | null;
  height: number | null;
  item_id: string | null;
  provider_request_id: string | null;
  created_by: string | null;
  created_at: string;
}

interface ExampleRow {
  id: string;
  item_id: string;
  storage_path: string | null;
  caption: string;
  prompt: string | null;
  width: number | null;
  height: number | null;
  provider: string | null;
  provider_job_id: string | null;
  created_by: string | null;
  created_at: string;
}

const isMissingAssets = (e: { code?: string; message?: string } | null | undefined) =>
  Boolean(e && (e.code === "PGRST205" || e.code === "42P01" || /media_assets/.test(e.message ?? "")));

export interface LibraryResult {
  assets: LibraryAsset[];
  /** media_assets is missing (migration 0011 not run): Add is unavailable, examples still show. */
  setupNeeded: boolean;
  /** One of the sources hit LIBRARY_LIMIT. */
  truncated: boolean;
  error: string | null;
  items: { id: string; title: string }[];
}

async function signed(supabase: ServerSupabase, bucket: string, paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, SIGNED_URL_TTL);
  for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
  return out;
}

const onHiggsfield = (provider: string | null) => Boolean(provider && provider.startsWith("higgsfield"));

/** Everything in the library, newest first, with short-lived signed URLs. */
export async function loadLibrary(
  supabase: ServerSupabase,
  userId: string | null,
  opts: { filter?: LibraryFilter; itemId?: string | null; limit?: number } = {},
): Promise<LibraryResult> {
  const filter = opts.filter ?? "all";
  const limit = opts.limit ?? LIBRARY_LIMIT;

  let examplesQuery = supabase
    .from("item_photos")
    .select(EXAMPLE_COLUMNS)
    .eq("source", "generated")
    .eq("status", "ready")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (opts.itemId) examplesQuery = examplesQuery.eq("item_id", opts.itemId);

  let assetsQuery = supabase.from("media_assets").select(ASSET_COLUMNS).order("created_at", { ascending: false }).limit(limit);
  if (filter !== "all") assetsQuery = assetsQuery.eq("kind", filter);
  if (opts.itemId) assetsQuery = assetsQuery.eq("item_id", opts.itemId);

  const [examples, assets, itemsRes] = await Promise.all([
    filter === "video" ? Promise.resolve({ data: [], error: null }) : examplesQuery,
    assetsQuery,
    supabase.from("marketing_items").select("id,title").order("updated_at", { ascending: false }),
  ]);

  const items = ((itemsRes.data ?? []) as { id: string; title: string }[]).map((i) => ({ id: i.id, title: i.title }));
  const titles = new Map(items.map((i) => [i.id, i.title]));
  const setupNeeded = isMissingAssets(assets.error);
  let error: string | null = null;
  if (examples.error && !isMissingTable(examples.error)) error = "Couldn't load the AI examples.";
  if (assets.error && !setupNeeded) error = "Couldn't load the library.";

  const exampleRows = ((examples.error ? [] : examples.data) ?? []) as ExampleRow[];
  const assetRows = ((assets.error ? [] : assets.data) ?? []) as AssetRow[];
  const [exampleUrls, assetUrls] = await Promise.all([
    signed(supabase, PHOTO_BUCKET, exampleRows.map((r) => r.storage_path).filter((p): p is string => Boolean(p))),
    signed(supabase, LIBRARY_BUCKET, assetRows.map((r) => r.storage_path)),
  ]);

  const list: LibraryAsset[] = [
    ...exampleRows
      .filter((r) => r.storage_path)
      .map((r): LibraryAsset => {
        const title = r.caption?.trim() || (r.prompt ?? "").trim().slice(0, 80) || "AI example";
        return {
          ref: `photo:${r.id}`,
          kind: "image",
          origin: "example",
          title,
          prompt: r.prompt,
          width: r.width,
          height: r.height,
          sizeBytes: null,
          item: titles.has(r.item_id) ? { id: r.item_id, title: titles.get(r.item_id)! } : null,
          url: exampleUrls.get(r.storage_path!) ?? null,
          fileName: downloadName(title, r.storage_path!, "AI example"),
          canDelete: Boolean(userId && r.created_by === userId),
          onHiggsfield: onHiggsfield(r.provider) && Boolean(r.provider_job_id),
          created_at: r.created_at,
        };
      }),
    ...assetRows.map((r): LibraryAsset => {
      const title = r.title.trim() || (r.kind === "video" ? "Video" : "Image");
      return {
        ref: `asset:${r.id}`,
        kind: r.kind,
        origin: r.origin,
        title,
        prompt: r.prompt,
        width: r.width,
        height: r.height,
        sizeBytes: r.size_bytes,
        item: r.item_id && titles.has(r.item_id) ? { id: r.item_id, title: titles.get(r.item_id)! } : null,
        url: assetUrls.get(r.storage_path) ?? null,
        fileName: downloadName(title, r.storage_path, r.kind === "video" ? "Video" : "Image"),
        canDelete: Boolean(userId && r.created_by === userId),
        onHiggsfield: Boolean(r.provider_request_id),
        created_at: r.created_at,
      };
    }),
  ];

  return {
    assets: sortNewest(list),
    setupNeeded,
    truncated: exampleRows.length >= limit || assetRows.length >= limit,
    error,
    items,
  };
}

export type DeleteResult =
  | { ok: true; higgsfield: "deleted" | "gone" | "failed" | "skipped" }
  | { ok: false; status: number; error: string };

/**
 * Deletes one asset: Higgsfield's copy first (when there is a request id and the key is set), then the row and the
 * stored file. A Higgsfield failure doesn't stop the delete here: its copy expires on its own after 7 days.
 */
export async function deleteLibraryAsset(
  supabase: ServerSupabase,
  userId: string,
  ref: LibraryRef,
  env: Env = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<DeleteResult> {
  const table = ref.table === "photo" ? "item_photos" : "media_assets";
  const columns = ref.table === "photo" ? "id,storage_path,source,provider,provider_job_id,created_by" : "id,storage_path,provider_request_id,created_by";
  const { data, error } = await supabase.from(table).select(columns).eq("id", ref.id).maybeSingle();
  if (error && !(ref.table === "asset" && isMissingAssets(error))) return { ok: false, status: 500, error: "Couldn't delete it. Please try again." };
  const row = data as unknown as {
    storage_path: string | null;
    source?: string;
    provider?: string | null;
    provider_job_id?: string | null;
    provider_request_id?: string | null;
    created_by: string | null;
  } | null;
  if (!row || (ref.table === "photo" && row.source !== "generated")) return { ok: false, status: 404, error: "That's already gone." };
  if (row.created_by !== userId) return { ok: false, status: 403, error: "Only the person who added this can delete it." };

  const requestId = ref.table === "photo" ? (onHiggsfield(row.provider ?? null) ? row.provider_job_id : null) : row.provider_request_id;
  let higgsfield: "deleted" | "gone" | "failed" | "skipped" = "skipped";
  if (requestId && isHiggsfieldConfigured(env)) {
    higgsfield = await deleteHiggsfieldRequest(readHiggsfieldConfig(env), requestId, fetchFn);
  }

  const { error: delError } = await supabase.from(table).delete().eq("id", ref.id);
  if (delError) return { ok: false, status: 500, error: "Couldn't delete it. Please try again." };
  if (row.storage_path) {
    const bucket = ref.table === "photo" ? PHOTO_BUCKET : LIBRARY_BUCKET;
    const { error: rmError } = await supabase.storage.from(bucket).remove([row.storage_path]);
    if (rmError) console.error("[library] stored file not removed");
  }
  return { ok: true, higgsfield };
}

/** Reads a response body, refusing anything over the library's size limit. */
async function readCapped(res: Response): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_LIBRARY_BYTES) return null;
  const reader = res.body?.getReader();
  if (!reader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.byteLength > MAX_LIBRARY_BYTES ? null : buf;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_LIBRARY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

export type LinkResult = { link: string; ok: true; asset: AssetRow } | { link: string; ok: false; error: string };

/**
 * Copies one Higgsfield result link into the library. Only Higgsfield's hosts are fetched, each redirect is checked
 * again, the size is capped and the bytes must really be an image or video.
 */
export async function addFromLink(
  supabase: ServerSupabase,
  link: string,
  opts: { itemId: string | null; env?: Env; fetchFn?: typeof fetch },
): Promise<LinkResult> {
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const check = { extra: extraHosts(env.HIGGSFIELD_RESULT_HOSTS), baseUrl: readHiggsfieldConfig(env).baseUrl };
  const first = parseHiggsfieldLink(link, check);
  if (!first) return { link, ok: false, error: "Only links to Higgsfield results can be added (https, on a Higgsfield address)." };

  let url = first.toString();
  let res: Response | null = null;
  for (let hop = 0; hop < 4; hop++) {
    if (!parseHiggsfieldLink(url, check)) return { link, ok: false, error: "That link redirected somewhere other than Higgsfield." };
    try {
      res = await fetchFn(url, { redirect: "manual", signal: AbortSignal.timeout(60_000), cache: "no-store" });
    } catch {
      return { link, ok: false, error: "Couldn't download that link. Check it opens in a browser, then try again." };
    }
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) break;
    url = new URL(next, url).toString();
    res = null;
  }
  if (!res || !res.ok) {
    return { link, ok: false, error: res?.status === 403 || res?.status === 404 ? "That link has expired or doesn't exist." : "Couldn't download that link." };
  }
  const bytes = await readCapped(res);
  if (!bytes) return { link, ok: false, error: "That file is over 50 MB, so it wasn't added." };
  const checked = checkLibraryBytes(bytes);
  if (!checked.ok) return { link, ok: false, error: checked.error };

  return saveBytes(supabase, bytes, checked.type, {
    origin: "link",
    title: titleFromLink(first),
    itemId: opts.itemId,
    link,
  });
}

/** Stores checked bytes in the bucket and records the row; the file is removed again if the row can't be saved. */
async function saveBytes(
  supabase: ServerSupabase,
  bytes: Uint8Array,
  type: LibraryType,
  meta: { origin: "link"; title: string; itemId: string | null; link: string },
): Promise<LinkResult> {
  const path = newLibraryPath(type);
  const bucket = supabase.storage.from(LIBRARY_BUCKET);
  const { error: upError } = await bucket.upload(path, bytes, { contentType: type, upsert: false });
  if (upError) return { link: meta.link, ok: false, error: "Downloaded, but couldn't be saved. Please try again." };
  const size = kindOf(type) === "image" ? await imageSize(bytes) : { width: null, height: null };
  const { data, error } = await supabase
    .from("media_assets")
    .insert({
      kind: kindOf(type),
      origin: meta.origin,
      storage_path: path,
      content_type: type,
      size_bytes: bytes.length,
      title: meta.title,
      item_id: meta.itemId,
      width: size.width,
      height: size.height,
    })
    .select(ASSET_COLUMNS)
    .single();
  if (error || !data) {
    await bucket.remove([path]).catch(() => null);
    return { link: meta.link, ok: false, error: "Downloaded, but couldn't be saved. Please try again." };
  }
  return { link: meta.link, ok: true, asset: data as AssetRow };
}

export { isMissingAssets };
