import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { draftFix } from "@/lib/seo/fix-draft-service";
import { fieldSchema, fixErrorResponse, pageUrlSchema, requireFix } from "@/lib/seo/fix-routes";
import { SourceError } from "@/lib/metrics/source-error";
import { shopifyFailureText, ShopifyDenied } from "@/lib/seo/shopify-seo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// `keyword`: the target search query when Fix was opened from a keyword opportunity (passed to the AI as data).
const bodySchema = z.object({ pageUrl: pageUrlSchema, field: fieldSchema, fresh: z.boolean().optional(), keyword: z.string().max(200).nullish() });

/**
 * "Draft" in the Fix panel: the only place one fix calls the AI, and only on that click. Returns a saved draft
 * without calling the model when the store content is unchanged. It never changes the store.
 */
export async function POST(request: Request) {
  const c = await requireFix();
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Nothing to draft.");
  try {
    const r = await draftFix(c, parsed.data);
    if (!r.ok) return jsonError(r.status, r.error, r.code);
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof ShopifyDenied || e instanceof SourceError) return jsonError(502, shopifyFailureText(e), "shopify");
    return fixErrorResponse(e, "seo fix draft");
  }
}
