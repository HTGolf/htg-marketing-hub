import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-route";
import { readMaxPages } from "@/lib/seo/config";
import { loadCompetitor, startCompetitorAudit } from "@/lib/seo/competitor-store";
import { requireSeo } from "@/lib/seo/route-helpers";

/** "Grade site" on a competitor: creates a run (or returns the one in progress). The crawling happens in /step. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireSeo(ctx.params);
  if (!c.ok) return c.response;
  const comp = await loadCompetitor(c.supabase, c.id);
  if (!comp.ok) return jsonError(comp.missing ? 503 : 500, comp.message, comp.missing ? "setup" : undefined);
  if (!comp.data) return jsonError(404, "That competitor no longer exists.");
  const r = await startCompetitorAudit(c.supabase, comp.data, readMaxPages());
  if (!r.ok) return jsonError(r.missing ? 503 : 500, r.message, r.missing ? "setup" : undefined);
  return NextResponse.json({ audit: r.data });
}
