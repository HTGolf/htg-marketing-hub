import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { fieldSchema, fixErrorResponse, pageUrlSchema, requireFix, respond } from "@/lib/seo/fix-routes";
import { applyFix } from "@/lib/seo/fix-service";
import { supabaseFixDb } from "@/lib/seo/fix-store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const bodySchema = z.object({
  pageUrl: pageUrlSchema,
  field: fieldSchema,
  imageId: z.string().max(200).nullish(),
  expected: z.string().max(5000),
  value: z.string().max(5000),
  key: z.guid(),
});

/**
 * Approve: one change to one field in Shopify, after a signed-in person pressed Approve in the Fix panel. Refused
 * without the write scope or when the live value changed since the panel opened; claimed once by its key.
 */
export async function POST(request: Request) {
  const c = await requireFix();
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "That change couldn't be read. Reload the panel and try again.");
  try {
    return respond(await applyFix({ client: c.client, db: supabaseFixDb(c.supabase) }, { id: c.userId, name: c.userName }, { ...parsed.data, origin: c.origin }));
  } catch (e) {
    return fixErrorResponse(e, "seo fix apply");
  }
}
