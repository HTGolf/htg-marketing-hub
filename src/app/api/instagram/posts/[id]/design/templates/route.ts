import { NextResponse } from "next/server";
import { z } from "zod";
import { instagramErrorResponse, jsonError, requirePost } from "@/lib/instagram/api";
import { DESIGN_SETUP_MESSAGE, MAX_TEMPLATES, checkDesign, downloadFrom, isMissingDesign, signDesignPaths, storeAsset, templateAssetPath } from "@/lib/instagram/design-store";
import { designPaths, type Design } from "@/lib/instagram/design";
import { INSTAGRAM_BUCKET } from "@/lib/instagram/store";
import { sniffImageType } from "@/lib/photos";
import { randomUUID } from "node:crypto";

export const maxDuration = 60;

const bodySchema = z.object({
  name: z.string().trim().min(1, "Give the template a name.").max(80, "Keep the name under 80 characters."),
  design: z.unknown(),
  /** Keep the photos in the template (a logo, a texture), or leave the frames empty for new photos. */
  keepPhotos: z.boolean().default(false),
});

/**
 * Saves the current design as a template the whole team can start new slides and posts from. Its photos are
 * copied under templates/<id>/ so the template doesn't depend on this post.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const checked = checkDesign(c.post.id, parsed.data.design);
  if (!checked.ok) return jsonError(400, checked.error);
  try {
    const { data: existing, error: countError } = await c.supabase.from("instagram_design_templates").select("id").limit(MAX_TEMPLATES);
    if (countError) return isMissingDesign(countError) ? jsonError(503, DESIGN_SETUP_MESSAGE, "setup") : jsonError(500, "Couldn't read the templates.");
    if ((existing ?? []).length >= MAX_TEMPLATES) return jsonError(409, `There are already ${MAX_TEMPLATES} templates. Delete one first.`);

    const id = randomUUID();
    const design: Design = structuredClone(checked.design);
    const moved = new Map<string, { path: string; width: number; height: number } | null>();
    for (const p of designPaths(design)) {
      if (!parsed.data.keepPhotos || p.startsWith("templates/")) {
        moved.set(p, parsed.data.keepPhotos ? { path: p, width: 0, height: 0 } : null);
        continue;
      }
      const bytes = await downloadFrom(c.supabase, INSTAGRAM_BUCKET, p);
      if (!bytes) return jsonError(400, "A photo in the design couldn't be read.");
      const stored = await storeAsset(c.supabase, templateAssetPath(id, sniffImageType(bytes) ?? "image/jpeg"), bytes);
      if ("error" in stored) return jsonError(422, stored.error);
      moved.set(p, stored);
    }
    for (const l of design.layers) {
      if (l.type !== "image" || !l.src) continue;
      const m = moved.get(l.src.path);
      if (m === null) {
        l.src = null;
        l.fx = 0.5;
        l.fy = 0.5;
        l.zoom = 1;
      } else if (m && m.width) l.src = m;
    }
    const { data, error } = await c.supabase
      .from("instagram_design_templates")
      .insert({ id, name: parsed.data.name, crop_ratio: c.post.crop_ratio, design, created_by_name: c.userName })
      .select("id,name,crop_ratio,created_by_name,created_at")
      .single();
    if (error || !data) return isMissingDesign(error) ? jsonError(503, DESIGN_SETUP_MESSAGE, "setup") : jsonError(500, "Couldn't save the template.");
    const urls = await signDesignPaths(c.supabase, designPaths(design));
    return NextResponse.json({
      template: { id: data.id, name: data.name, ratio: data.crop_ratio, design, createdByName: data.created_by_name, createdAt: data.created_at },
      urls,
    });
  } catch (e) {
    return instagramErrorResponse(e, "save template");
  }
}
