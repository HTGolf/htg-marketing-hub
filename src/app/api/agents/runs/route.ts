import { NextResponse } from "next/server";
import { z } from "zod";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { agentsErrorResponse, jsonError, nameFromEmail } from "@/lib/agents/api";
import { AGENT_IDS } from "@/lib/agents/registry";
import { startManualRun } from "@/lib/agents/service";
import { createClient } from "@/lib/supabase/server";

const bodySchema = z.object({
  agentId: z.enum(AGENT_IDS),
  task: z.string().trim().min(3, "Say what the agent should do").max(4000, "That is too long; keep it under 4,000 characters"),
  itemId: z.guid().optional(),
});

/** POST /api/agents/runs: hand a job to an agent. Starts the run record only; no model call happens here. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return jsonError(401, "Not signed in");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  if (!isAiConfigured()) return jsonError(503, AI_NOT_CONNECTED_MESSAGE, "config");
  try {
    const out = await startManualRun(supabase, { id: auth.user.id, name: nameFromEmail(auth.user.email) }, parsed.data);
    if (!out.ok) return jsonError(out.status, out.error, out.code);
    return NextResponse.json({ runId: out.run.id }, { status: 201 });
  } catch (e) {
    return agentsErrorResponse(e, "start run");
  }
}
