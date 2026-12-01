import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-route";
import { readSeoConfig } from "@/lib/seo/config";
import { requireSeo } from "@/lib/seo/route-helpers";
import { startAudit } from "@/lib/seo/store";

/** "Run audit": creates a run (or returns the one in progress). The crawling happens in /step. */
export async function POST() {
  const c = await requireSeo();
  if (!c.ok) return c.response;
  const cfg = readSeoConfig();
  if (!cfg.ok) return jsonError(503, cfg.message, "config");
  const r = await startAudit(c.supabase, cfg);
  if (!r.ok) return jsonError(r.missing ? 503 : 500, r.message, r.missing ? "setup" : undefined);
  return NextResponse.json({ audit: r.data });
}
