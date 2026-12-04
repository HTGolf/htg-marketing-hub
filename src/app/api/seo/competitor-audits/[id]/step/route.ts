import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-route";
import { competitorConfig } from "@/lib/seo/competitors";
import { loadRunTarget, pruneCompetitorRuns } from "@/lib/seo/competitor-store";
import { requireSeo } from "@/lib/seo/route-helpers";
import { stepAudit } from "@/lib/seo/store";

// Each step works for at most about 30 seconds (plus one request timeout), well under this limit.
export const maxDuration = 60;

/**
 * Advances a competitor grading run by one time-boxed step: the same crawl as our own audit, on the address the
 * run started with. Never uses the storefront password (storefront: false).
 */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireSeo(ctx.params);
  if (!c.ok) return c.response;
  const target = await loadRunTarget(c.supabase, c.id);
  if (!target.ok) return jsonError(target.missing ? 503 : 500, target.message);
  if (!target.data) return jsonError(404, "That grading run no longer exists.");
  const cfg = competitorConfig(target.data.site_url);
  if (!cfg.ok) return jsonError(400, cfg.message);
  const r = await stepAudit(c.supabase, c.id, cfg, { storefront: false }, { table: "seo_competitor_audits", prune: pruneCompetitorRuns(target.data.competitor_id) });
  if (!r.ok) return jsonError("notFound" in r ? 404 : r.missing ? 503 : 500, r.message);
  return NextResponse.json({ audit: r.data });
}
