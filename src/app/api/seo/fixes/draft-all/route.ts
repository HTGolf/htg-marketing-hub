import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { SpendCapError } from "@/lib/ai/spend-cap";
import { SourceError } from "@/lib/metrics/source-error";
import { MAX_DRAFT_BATCH } from "@/lib/seo/fix-draft";
import { draftFix } from "@/lib/seo/fix-draft-service";
import { fieldSchema, fixErrorResponse, pageUrlSchema, requireFix } from "@/lib/seo/fix-routes";
import { FixMissingError } from "@/lib/seo/fix-store";
import { shopifyFailureText, ShopifyDenied } from "@/lib/seo/shopify-seo";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({
  // The browser shows the count and asks before sending; the server insists on both.
  confirmed: z.literal(true),
  items: z.array(z.object({ pageUrl: pageUrlSchema, field: fieldSchema })).min(1).max(MAX_DRAFT_BATCH),
});

/**
 * "Draft all" for the visible fix list, after its confirmation: at most MAX_DRAFT_BATCH rows, one AI call each,
 * one after another, saved as they go (rows with a saved draft for unchanged content cost nothing). Stops at the
 * spend cap. Nothing is applied: each change still needs its own Approve.
 */
export async function POST(request: Request) {
  const c = await requireFix();
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, `Confirm first, and draft at most ${MAX_DRAFT_BATCH} at a time.`);
  const results: { pageUrl: string; field: string; ok: boolean; saved?: boolean; error?: string }[] = [];
  let stopped: string | null = null;
  try {
    for (const item of parsed.data.items) {
      try {
        const r = await draftFix(c, item);
        results.push(r.ok ? { ...item, ok: true, saved: r.saved } : { ...item, ok: false, error: r.error });
      } catch (e) {
        if (e instanceof SpendCapError || e instanceof FixMissingError) {
          stopped = e.message;
          break;
        }
        if (e instanceof ShopifyDenied || e instanceof SourceError) {
          results.push({ ...item, ok: false, error: shopifyFailureText(e) });
          continue;
        }
        throw e;
      }
    }
  } catch (e) {
    return fixErrorResponse(e, "seo fix draft all");
  }
  const drafted = results.filter((r) => r.ok && !r.saved).length;
  const reused = results.filter((r) => r.ok && r.saved).length;
  return NextResponse.json({ drafted, reused, failed: results.filter((r) => !r.ok).length, stopped, results });
}
