import sharp from "sharp";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const bucket = "htg-email-images";
const max = 4194304;
const fail = (error: string, status = 400) => Response.json({ error }, { status });
async function storage() {
  if (!(await requireUser().catch(() => null))) return null;
  return createAdminClient()?.storage.from(bucket);
}
export async function POST(req: Request) {
  const store = await storage();
  if (!store) return fail("Sign in and connect Supabase storage.", 403);
  if (Number(req.headers.get("content-length")) > max + 65536) return fail("Image too large.", 413);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size || file.size > max) return fail("Choose an image up to 4 MB.");
  try {
    const source = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 32000000 });
    const meta = await source.metadata();
    if (!meta.format || !["jpeg", "webp", "png"].includes(meta.format) || (meta.pages ?? 1) > 1)
      return fail("Use a static JPG, WebP or PNG.");
    const image = source.rotate().resize(1200, 2400, { fit: "inside", withoutEnlargement: true });
    const png = !!meta.hasAlpha;
    const bytes = await (png ? image.png() : image.jpeg({ quality: 89 })).toBuffer();
    if (bytes.length > max) return fail("Choose a smaller image.");
    const name = crypto.randomUUID() + (png ? ".png" : ".jpg");
    const { error } = await store.upload(name, bytes, {
      contentType: png ? "image/png" : "image/jpeg",
      cacheControl: "31536000",
      upsert: false,
    });
    if (error) return fail("Check image storage and migration 0017.", 503);
    return Response.json({ url: store.getPublicUrl(name).data.publicUrl });
  } catch {
    return fail("Image could not be processed. Try a smaller static image.");
  }
}
export async function GET() {
  const store = await storage();
  if (!store) return fail("Sign in and connect Supabase storage.", 403);
  const { data, error } = await store.list("", { limit: 100, sortBy: { column: "created_at", order: "desc" } });
  if (error) return fail("Image library unavailable.", 503);
  return Response.json(
    {
      images: data
        .filter((f) => /^[0-9a-f-]+\.(jpg|png)$/.test(f.name))
        .map((f) => ({ url: store.getPublicUrl(f.name).data.publicUrl, name: "" })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
