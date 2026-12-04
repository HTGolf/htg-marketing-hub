import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, jsonError } from "@/lib/api-route";
import { nameFromEmail } from "@/lib/instagram/store";
import { writeTakeaways } from "@/lib/seo/competitor-takeaways-service";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.object({ fresh: z.boolean().optional() });

/**
 * "Find what we can learn": the only place competitor grading calls the AI, and only on that click. Returns the
 * saved takeaways without calling the model when neither audit changed.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return jsonError(401, "Not signed in");
  const { id } = await ctx.params;
  if (!z.guid().safeParse(id).success) return jsonError(404, "Not found.");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Bad request.");
  try {
    const r = await writeTakeaways({ supabase, userName: nameFromEmail(auth.user.email) }, id, parsed.data);
    if (!r.ok) return jsonError(r.status, r.error, r.code);
    return NextResponse.json(r);
  } catch (e) {
    return errorResponse(e, "seo competitor takeaways");
  }
}
