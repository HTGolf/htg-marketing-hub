import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { fixErrorResponse, requireFix, respond } from "@/lib/seo/fix-routes";
import { undoFix } from "@/lib/seo/fix-service";
import { supabaseFixDb } from "@/lib/seo/fix-store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const bodySchema = z.object({ changeId: z.guid(), key: z.guid() });

/** Undo, after the person confirmed it: restores the old value of one applied change, recorded like any change. */
export async function POST(request: Request) {
  const c = await requireFix();
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Invalid request");
  try {
    return respond(await undoFix({ client: c.client, db: supabaseFixDb(c.supabase) }, { id: c.userId, name: c.userName }, { ...parsed.data, origin: c.origin }));
  } catch (e) {
    return fixErrorResponse(e, "seo fix undo");
  }
}
