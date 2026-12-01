import { jsonError } from "@/lib/api-route";
import { fixListCsv } from "@/lib/seo/fix-list";
import { loadFixListData, loadLatestFullAudit } from "@/lib/seo/fix-list-data";
import { loadOpportunities } from "@/lib/seo/opportunities-load";
import { requireSeo } from "@/lib/seo/route-helpers";

export const dynamic = "force-dynamic";

/**
 * The fix list of the latest audit as a spreadsheet (CSV): one row per problem and page, most important first,
 * with how to fix it, whether the hub can fix it, and the ticks, then the keyword opportunities from Search
 * Console (cached numbers, last 28 days; none when it isn't connected or has no data). Works without migration
 * 0010 (no ticks then).
 */
export async function GET() {
  const c = await requireSeo();
  if (!c.ok) return c.response;
  const latest = await loadLatestFullAudit(c.supabase);
  if (!latest.ok) return jsonError(latest.missing ? 503 : 500, latest.message);
  if (!latest.audit) return jsonError(404, "There's no finished audit yet. Run one first.");
  const [data, opps] = await Promise.all([loadFixListData(c.supabase, latest.audit), loadOpportunities(latest.audit.issues)]);
  const day = latest.audit.started_at.slice(0, 10);
  // Byte order mark so Excel reads the file as UTF-8.
  return new Response(`﻿${fixListCsv(data.rows, data.ticks, opps.opportunities, opps.rangeLabel)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="seo-fix-list-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
