import { NextResponse } from "next/server";
import { EDITABLE, instagramErrorResponse, jsonError, requirePost } from "@/lib/instagram/api";
import { postProblems } from "@/lib/instagram/rules";
import { approvalHash, ensureFinals, loadMedia, signedUrls } from "@/lib/instagram/store";

export const maxDuration = 60;

/**
 * Renders the exact JPEGs Instagram would receive and returns links to them with the approval hash. The confirm
 * and schedule dialogs show these images; publishing and scheduling then require the same hash, so what was
 * looked at is what goes out.
 */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  if (!EDITABLE.includes(c.post.status)) return jsonError(409, "This post can't be changed now.");
  try {
    const rows = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? [];
    const problems = postProblems({ format: c.post.format, caption: c.post.caption, media: rows });
    if (problems.length) return NextResponse.json({ problems });
    const media = await ensureFinals(c.supabase, c.post, rows);
    const urls = await signedUrls(c.supabase, media.map((m) => m.final_path ?? ""));
    return NextResponse.json({
      problems: [],
      hash: approvalHash(c.post, media),
      images: media.map((m) => (m.final_path ? (urls.get(m.final_path) ?? null) : null)),
    });
  } catch (e) {
    return instagramErrorResponse(e, "prepare");
  }
}
