import { renderToBuffer } from "@react-pdf/renderer";
import { NextResponse } from "next/server";
import { brandGuardrails } from "@/lib/brand";
import { BriefDocument } from "@/lib/pdf/brief";
import { createClient } from "@/lib/supabase/server";
import type { MarketingItem } from "@/lib/types";

export const runtime = "nodejs";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { id } = await ctx.params;
  const { data: item } = await supabase
    .from("marketing_items")
    .select("*")
    .eq("id", id)
    .maybeSingle<MarketingItem>();
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: vision } = await supabase.from("brand_vision").select("content").maybeSingle();
  const guardrails = brandGuardrails(vision?.content ?? "");

  const buffer = await renderToBuffer(<BriefDocument item={item} guardrails={guardrails} />);
  const filename = `${item.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "brief"}-brief.pdf`;

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
