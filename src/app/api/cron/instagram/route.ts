import type { NextRequest } from "next/server";
import { isAuthorizedCron } from "@/lib/agents/cron";
import { runInstagramCron } from "@/lib/instagram/service";
import { InstagramMissingError } from "@/lib/instagram/store";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
// No new post starts unless it can finish before this; the rest wait for the next call.
const TIME_BUDGET_MS = 260_000;

/**
 * GET /api/cron/instagram: publishes scheduled posts whose time has passed. Vercel Cron calls it once a day
 * (vercel.json); any scheduler that sends "Authorization: Bearer <CRON_SECRET>" more often makes it precise.
 * Uses the service role (no user session). Each post is claimed atomically, and a failed post is never retried.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const db = createAdminClient();
  if (!db) return Response.json({ ok: false, error: "Scheduled posts are off: SUPABASE_SERVICE_ROLE_KEY isn't set." }, { status: 503 });
  try {
    const result = await runInstagramCron(db, { deadline: Date.now() + TIME_BUDGET_MS });
    return Response.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof InstagramMissingError) return Response.json({ ok: false, error: e.message }, { status: 503 });
    console.error("[instagram] cron failed", e instanceof Error ? e.name : typeof e);
    return Response.json({ ok: false, error: "The Instagram cron failed." }, { status: 500 });
  }
}
