import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { LIBRARY_BUCKET, LIBRARY_SETUP_MESSAGE, MAX_UPLOADS, checkDeclaredLibraryFile, newLibraryPath, type LibraryType } from "@/lib/library";
import { isMissingAssets } from "@/lib/library-data";
import { requireUser } from "@/lib/library-route";

const bodySchema = z.object({
  files: z
    .array(z.object({ name: z.string().max(300), type: z.string().max(100), size: z.number().int().nonnegative() }))
    .min(1)
    .max(MAX_UPLOADS),
});

/**
 * Step one of an upload: one signed upload URL per acceptable file, at a path this server chooses. Files go straight
 * to the private bucket (videos never pass through this function), and are checked by content on confirm.
 */
export async function POST(request: Request) {
  const c = await requireUser();
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");

  const { error } = await c.supabase.from("media_assets").select("id").limit(1);
  if (error) return isMissingAssets(error) ? jsonError(503, LIBRARY_SETUP_MESSAGE, "setup") : jsonError(500, "Couldn't start the upload.");

  const bucket = c.supabase.storage.from(LIBRARY_BUCKET);
  const uploads: ({ index: number; path: string; token: string } | { index: number; error: string })[] = [];
  for (const [index, file] of parsed.data.files.entries()) {
    const check = checkDeclaredLibraryFile(file);
    if (!check.ok) {
      uploads.push({ index, error: check.error });
      continue;
    }
    const { data, error: signError } = await bucket.createSignedUploadUrl(newLibraryPath(file.type as LibraryType));
    if (signError || !data) {
      uploads.push({ index, error: `${file.name || "This file"} couldn't be uploaded. Please try again.` });
      continue;
    }
    uploads.push({ index, path: data.path, token: data.token });
  }
  return NextResponse.json({ uploads });
}
