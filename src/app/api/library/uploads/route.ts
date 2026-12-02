import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { LIBRARY_BUCKET, LIBRARY_SETUP_MESSAGE, MAX_TITLE, checkLibraryBytes, isOwnLibraryPath, kindOf } from "@/lib/library";
import { ASSET_COLUMNS, isMissingAssets, type AssetRow } from "@/lib/library-data";
import { checkItem, requireUser } from "@/lib/library-route";
import { imageSize } from "@/lib/photos-data";

export const maxDuration = 60;

const schema = z.object({
  path: z.string().max(200),
  title: z.string().trim().max(MAX_TITLE).default(""),
  itemId: z.string().max(60).nullish(),
});

/**
 * Step two of an upload: the browser has put the file at a path this server handed out. The bytes are checked
 * here by content (type and size); anything that fails is deleted again.
 */
export async function POST(request: Request) {
  const c = await requireUser();
  if (!c.ok) return c.response;
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const { path, title } = parsed.data;
  if (!isOwnLibraryPath(path)) return jsonError(400, "That upload isn't one this hub started.");
  const itemId = await checkItem(c.supabase, parsed.data.itemId);
  if (itemId === false) return jsonError(400, "That item doesn't exist any more.");

  const bucket = c.supabase.storage.from(LIBRARY_BUCKET);
  const discard = () => bucket.remove([path]).catch(() => null);

  const { data: existing, error: existsError } = await c.supabase.from("media_assets").select("id").eq("storage_path", path).maybeSingle();
  if (existsError) {
    if (isMissingAssets(existsError)) {
      await discard();
      return jsonError(503, LIBRARY_SETUP_MESSAGE, "setup");
    }
    return jsonError(500, "Couldn't save the file.");
  }
  if (existing) return jsonError(409, "That file is already saved.");

  const { data: blob, error: dlError } = await bucket.download(path);
  if (dlError || !blob) return jsonError(400, "The upload didn't arrive. Please try again.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const check = checkLibraryBytes(bytes);
  if (!check.ok || !isOwnLibraryPath(path, check.type)) {
    await discard();
    return jsonError(422, check.ok ? "The file's contents don't match its type." : check.error);
  }
  const kind = kindOf(check.type);
  const { width, height } = kind === "image" ? await imageSize(bytes) : { width: null, height: null };
  const { data: row, error } = await c.supabase
    .from("media_assets")
    .insert({ kind, origin: "upload", storage_path: path, content_type: check.type, size_bytes: bytes.length, title, item_id: itemId, width, height })
    .select(ASSET_COLUMNS)
    .single();
  if (error || !row) {
    await discard();
    return jsonError(500, "Couldn't save the file.");
  }
  return NextResponse.json({ ok: true, id: (row as AssetRow).id });
}

