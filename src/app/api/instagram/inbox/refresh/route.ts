import { NextResponse } from "next/server";
import { clearInboxCache } from "@/lib/instagram/inbox";
import { requireInboxUser } from "@/lib/instagram/inbox-service";

export const dynamic = "force-dynamic";

/** Refresh: forget what the inbox read, so the page's next load asks Meta again. Never calls a model. */
export async function POST() {
  const user = await requireInboxUser();
  if (!user.ok) return user.response;
  clearInboxCache();
  return NextResponse.json({ ok: true });
}
