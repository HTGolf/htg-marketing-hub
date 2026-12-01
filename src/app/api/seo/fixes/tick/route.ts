import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { fixErrorResponse, pageUrlSchema, requireFix } from "@/lib/seo/fix-routes";
import { setTick } from "@/lib/seo/fix-store";
import { ruleFor } from "@/lib/seo/rules";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ code: z.string().max(80), pageUrl: pageUrlSchema, on: z.boolean() });

/** Ticks a fix list item off (or back on), for the site, by issue and page. Nothing outside the hub changes. */
export async function POST(request: Request) {
  const c = await requireFix({ shopify: false });
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !ruleFor(parsed.data.code)) return jsonError(400, "Invalid request");
  try {
    await setTick(c.supabase, { site: c.origin, code: parsed.data.code, url: parsed.data.pageUrl, on: parsed.data.on, userId: c.userId, userName: c.userName });
    return NextResponse.json({ ok: true, on: parsed.data.on });
  } catch (e) {
    return fixErrorResponse(e, "seo tick");
  }
}
