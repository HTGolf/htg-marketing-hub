import { NextResponse } from "next/server";
import { z } from "zod";
import { instagramErrorResponse, jsonError, postView, requirePost } from "@/lib/instagram/api";
import { publishWith, resolveAccount } from "@/lib/instagram/service";

export const maxDuration = 300;

const bodySchema = z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) });

/**
 * "Publish now", after the confirmation dialog. The hash is the one the dialog's preview was made from: if the
 * post changed since, nothing is posted. The post is claimed atomically, so a double click cannot post twice.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Look at the preview again before publishing.");
  const account = await resolveAccount();
  if (!account.ok) return jsonError(503, account.reason, "not_connected");
  try {
    const result = await publishWith(
      c.supabase,
      { postId: c.post.id, from: ["draft", "scheduled", "failed"], via: "manual", by: { id: c.userId, name: c.userName }, expectedHash: parsed.data.hash },
      account,
    );
    const post = await postView(c.supabase, c.post.id);
    if (result.ok) return NextResponse.json({ ok: true, permalink: result.permalink, post });
    return NextResponse.json({ ok: false, error: result.error, posted: result.posted, post }, { status: result.claimed ? 502 : 409 });
  } catch (e) {
    return instagramErrorResponse(e, "publish");
  }
}
