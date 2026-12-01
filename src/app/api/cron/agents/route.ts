import type { NextRequest } from "next/server";
import { isAiConfigured } from "@/lib/ai/run";
import { isAuthorizedCron } from "@/lib/agents/cron";
import { runCron } from "@/lib/agents/service";
import { AgentsMissingError } from "@/lib/agents/store";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
// Stop starting new steps with time to save before the function limit; unfinished runs continue next time.
const TIME_BUDGET_MS = 200_000;

/**
 * GET /api/cron/agents: the one daily tick (vercel.json). Vercel sends "Authorization: Bearer <CRON_SECRET>".
 * Decides which agents are due, records skips with no model call when their data has not changed, and advances
 * scheduled runs within the time budget. Uses the service role (no user session). It never approves anything.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const db = createAdminClient();
  if (!db) return Response.json({ ok: false, error: "Scheduled runs are off: SUPABASE_SERVICE_ROLE_KEY isn't set." }, { status: 503 });
  if (!isAiConfigured()) return Response.json({ ok: false, error: "AI isn't connected." }, { status: 503 });
  try {
    const result = await runCron(db, { deadline: Date.now() + TIME_BUDGET_MS });
    return Response.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof AgentsMissingError) return Response.json({ ok: false, error: e.message }, { status: 503 });
    console.error("[agents] cron failed", e instanceof Error ? e.name : typeof e);
    return Response.json({ ok: false, error: "The agents cron failed." }, { status: 500 });
  }
}
