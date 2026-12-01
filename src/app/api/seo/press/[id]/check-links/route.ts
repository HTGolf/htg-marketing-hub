import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-route";
import { readSeoConfig } from "@/lib/seo/config";
import { MAX_LINK_CHECKS, checkPressBacklinks } from "@/lib/seo/press-data";
import { requireSeo } from "@/lib/seo/route-helpers";

export const maxDuration = 60;

/** "Check links": loads each backlink page (public https only) and records whether it still links to the site. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireSeo(ctx.params);
  if (!c.ok) return c.response;
  const cfg = readSeoConfig();
  if (!cfg.ok) return jsonError(503, `Set up the site address first. ${cfg.message}`, "config");
  const r = await checkPressBacklinks(c.supabase, c.id, cfg.host);
  if (!r.ok) return jsonError(r.missing ? 503 : 500, r.message);
  return NextResponse.json({ backlinks: r.data, limit: MAX_LINK_CHECKS });
}
