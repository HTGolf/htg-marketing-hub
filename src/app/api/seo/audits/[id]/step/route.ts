import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-route";
import { readSeoConfig } from "@/lib/seo/config";
import { requireSeo } from "@/lib/seo/route-helpers";
import { stepAudit } from "@/lib/seo/store";

// Each step works for at most about 30 seconds (plus one request timeout), well under this limit.
export const maxDuration = 60;

/** Advances a running audit by one time-boxed step. The browser calls this repeatedly while the page is open. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireSeo(ctx.params);
  if (!c.ok) return c.response;
  const cfg = readSeoConfig();
  if (!cfg.ok) return jsonError(503, cfg.message, "config");
  const r = await stepAudit(c.supabase, c.id, cfg);
  if (!r.ok) return jsonError("notFound" in r ? 404 : r.missing ? 503 : 500, r.message);
  return NextResponse.json({ audit: r.data });
}
