import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { fieldSchema, fixErrorResponse, pageUrlSchema, requireFix } from "@/lib/seo/fix-routes";
import { readTarget } from "@/lib/seo/fix-service";
import { FIX_SETUP_MESSAGE, fixTablesReady, loadDraft } from "@/lib/seo/fix-store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const bodySchema = z.object({ pageUrl: pageUrlSchema, field: fieldSchema });

/**
 * Opens the Fix panel: the current values read live from Shopify (never from the crawl), plus a saved draft if one
 * exists. Reads only; runs when someone presses Fix.
 */
export async function POST(request: Request) {
  const c = await requireFix();
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Invalid request");
  try {
    if (!(await fixTablesReady(c.supabase))) return jsonError(503, FIX_SETUP_MESSAGE, "setup");
    const out = await readTarget(c.client, { ...parsed.data, origin: c.origin });
    if (out.status !== 200) return NextResponse.json(out.body, { status: out.status });
    const target = out.body.target as { id: string };
    const saved = await loadDraft(c.supabase, target.id, parsed.data.field);
    return NextResponse.json({
      ...out.body,
      draft: saved ? { draft: saved.draft, at: saved.created_at, by: saved.created_by_name } : null,
    });
  } catch (e) {
    return fixErrorResponse(e, "seo fix target");
  }
}
