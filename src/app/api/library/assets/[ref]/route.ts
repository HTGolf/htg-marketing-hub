import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-route";
import { parseRef } from "@/lib/library";
import { deleteLibraryAsset } from "@/lib/library-data";
import { requireUser } from "@/lib/library-route";

/** Deletes an asset from the hub, and Higgsfield's copy when the hub knows its request id. Cannot be undone. */
export async function DELETE(_request: Request, ctx: { params: Promise<{ ref: string }> }) {
  const c = await requireUser();
  if (!c.ok) return c.response;
  const ref = parseRef(decodeURIComponent((await ctx.params).ref));
  if (!ref) return jsonError(404, "That's already gone.");
  const result = await deleteLibraryAsset(c.supabase, c.userId, ref);
  if (!result.ok) return jsonError(result.status, result.error);
  return NextResponse.json({ ok: true, higgsfield: result.higgsfield });
}
