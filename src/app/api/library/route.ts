import { NextResponse } from "next/server";
import { z } from "zod";
import { parseFilter } from "@/lib/library";
import { loadLibrary } from "@/lib/library-data";
import { requireUser } from "@/lib/library-route";

/** The library with fresh signed URLs (the page calls this when its URLs have expired). */
export async function GET(request: Request) {
  const c = await requireUser();
  if (!c.ok) return c.response;
  const params = new URL(request.url).searchParams;
  const item = params.get("item");
  const result = await loadLibrary(c.supabase, c.userId, {
    filter: parseFilter(params.get("type")),
    itemId: item && z.guid().safeParse(item).success ? item : null,
  });
  return NextResponse.json({ assets: result.assets, setupNeeded: result.setupNeeded, truncated: result.truncated, error: result.error });
}
