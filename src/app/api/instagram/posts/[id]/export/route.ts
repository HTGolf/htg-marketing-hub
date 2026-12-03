import { NextResponse } from "next/server";
import { instagramErrorResponse, jsonError, requirePost } from "@/lib/instagram/api";
import { attachment, captionFile, exportBaseName, slideFileName } from "@/lib/instagram/export";
import { INSTAGRAM_BUCKET, ensureFinals, loadMedia } from "@/lib/instagram/store";
import { buildZip } from "@/lib/zip";

export const maxDuration = 60;

/**
 * "Download for Instagram": the exact JPEGs Instagram would get (rendered like Publish does: cropped, 1080 px
 * wide, sRGB, no metadata) and the caption. Works without the Instagram connection, in any status.
 *
 *   GET …/export            a .zip with 01.jpg, 02.jpg… and caption.txt in a folder
 *   GET …/export?file=2     the second slide as a JPEG
 *   GET …/export?file=caption  caption.txt
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const file = new URL(request.url).searchParams.get("file");
  const base = exportBaseName(c.post);
  const headers = (type: string, name: string, length: number) => ({
    "Content-Type": type,
    "Content-Disposition": attachment(name),
    "Content-Length": String(length),
    "Cache-Control": "private, no-store",
  });

  if (file === "caption") {
    const text = Buffer.from(captionFile(c.post.caption), "utf8");
    return new NextResponse(new Uint8Array(text), { headers: headers("text/plain; charset=utf-8", `${base}-caption.txt`, text.length) });
  }
  const index = file === null ? null : Number(file) - 1;
  if (index !== null && (!Number.isInteger(index) || index < 0)) return jsonError(400, "Invalid file.");

  try {
    const rows = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? [];
    if (!rows.length) return jsonError(409, "Add a photo before downloading.");
    if (index !== null && index >= rows.length) return jsonError(404, "That slide doesn't exist.");
    // Rendering only touches the photos asked for.
    const media = await ensureFinals(c.supabase, c.post, index === null ? rows : [rows[index]]);
    const bucket = c.supabase.storage.from(INSTAGRAM_BUCKET);
    const read = async (path: string | null) => {
      if (!path) throw new Error("A photo couldn't be prepared for Instagram.");
      const { data, error } = await bucket.download(path);
      if (error || !data) throw new Error("A prepared photo couldn't be read from storage.");
      return new Uint8Array(await data.arrayBuffer());
    };

    if (index !== null) {
      const bytes = await read(media[0].final_path);
      return new NextResponse(bytes, { headers: headers("image/jpeg", `${base}-${slideFileName(index)}`, bytes.length) });
    }
    const entries = [];
    for (const [i, m] of media.entries()) entries.push({ name: `${base}/${slideFileName(i)}`, data: await read(m.final_path) });
    entries.push({ name: `${base}/caption.txt`, data: Buffer.from(captionFile(c.post.caption), "utf8") });
    const zip = buildZip(entries);
    return new NextResponse(new Uint8Array(zip), { headers: headers("application/zip", `${base}.zip`, zip.length) });
  } catch (e) {
    return instagramErrorResponse(e, "export");
  }
}
