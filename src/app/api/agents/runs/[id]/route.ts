import { NextResponse } from "next/server";
import { z } from "zod";
import { agentsErrorResponse, jsonError, loadRunView } from "@/lib/agents/api";
import { advanceRun } from "@/lib/agents/runner";
import { createClient } from "@/lib/supabase/server";

// One step per request: a model call plus its lookups fits well inside this.
export const maxDuration = 300;
const STEP_BUDGET_MS = 200_000;

async function context(params: Promise<{ id: string }>) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { id } = await params;
  return { supabase, userId: auth.user?.id ?? null, id: z.guid().safeParse(id).success ? id : null };
}

/** GET /api/agents/runs/<id>: the run as the page shows it. Reads only. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, userId, id } = await context(params);
  if (!userId) return jsonError(401, "Not signed in");
  if (!id) return jsonError(404, "Run not found.");
  try {
    const view = await loadRunView(supabase, id, userId);
    return view ? NextResponse.json(view) : jsonError(404, "Run not found.");
  } catch (e) {
    return agentsErrorResponse(e, "read run");
  }
}

/** POST /api/agents/runs/<id> { action: "advance" }: take the next step of an unfinished run, then return it. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, userId, id } = await context(params);
  if (!userId) return jsonError(401, "Not signed in");
  if (!id) return jsonError(404, "Run not found.");
  const body = (await request.json().catch(() => ({}))) as { action?: unknown };
  if (body.action !== "advance") return jsonError(400, "Invalid request");
  try {
    const out = await advanceRun(supabase, id, { deadline: Date.now() + STEP_BUDGET_MS, maxSteps: 1 });
    if (!out.run) return jsonError(404, "Run not found.");
    const view = await loadRunView(supabase, id, userId);
    return NextResponse.json({ ...view, busy: out.busy });
  } catch (e) {
    return agentsErrorResponse(e, "advance run");
  }
}
