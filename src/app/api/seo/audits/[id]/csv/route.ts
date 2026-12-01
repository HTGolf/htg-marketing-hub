import { jsonError } from "@/lib/api-route";
import { issuesToCsv } from "@/lib/seo/diff";
import { requireSeo } from "@/lib/seo/route-helpers";
import { loadAuditIssues } from "@/lib/seo/store";

/** The issue list of one finished audit as CSV (one row per issue and address). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireSeo(ctx.params);
  if (!c.ok) return c.response;
  const r = await loadAuditIssues(c.supabase, c.id);
  if (!r.ok) return jsonError(r.missing ? 503 : 404, r.message);
  const day = r.data.started_at.slice(0, 10);
  // Byte order mark so Excel reads the file as UTF-8.
  return new Response(`﻿${issuesToCsv(r.data.issues)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="seo-audit-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
