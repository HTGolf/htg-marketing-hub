import { NextResponse } from "next/server";
import { z } from "zod";
import { executeWrite } from "@/lib/assistant/tools";
import { agentsErrorResponse, jsonError, nameFromEmail } from "@/lib/agents/api";
import { AGENTS } from "@/lib/agents/registry";
import { ACTION_COLUMNS, type ActionRow } from "@/lib/agents/types";
import { getAction } from "@/lib/agents/store";
import { validateStoredAction } from "@/lib/agents/tools";
import { toActionView } from "@/lib/agents/view";
import { createClient } from "@/lib/supabase/server";

// Approving a change runs the shared write functions inside this request.
export const maxDuration = 60;

const bodySchema = z.object({ action: z.enum(["approve", "dismiss"]) });

/**
 * POST /api/agents/actions/<id> { action: "approve" | "dismiss" }. Signed-in people only (the cron has no path
 * here). Approve runs the change that was stored when the agent proposed it, validated again, exactly once.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return jsonError(401, "Not signed in");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) return jsonError(404, "Proposed change not found.");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");

  try {
    const action = await getAction(supabase, id);
    if (!action) return jsonError(404, "Proposed change not found.");
    if (action.status !== "pending") {
      return jsonError(409, action.status === "dismissed" ? "This change was already dismissed." : "This change was already approved.", "already_decided");
    }
    const valid = validateStoredAction(AGENTS[action.agent_id] ?? null, action.tool_name, action.tool_input);
    if (parsed.data.action === "approve" && !valid.ok) {
      return jsonError(422, `This change can't be made: ${valid.error}`);
    }

    // Atomic: only one request can move it out of "pending".
    const decided = {
      decided_by: auth.user.id,
      decided_by_name: nameFromEmail(auth.user.email),
      decided_at: new Date().toISOString(),
    };
    const next = parsed.data.action === "approve" ? "approved" : "dismissed";
    const { data: won } = await supabase
      .from("agent_actions")
      .update({ status: next, ...decided, ...(next === "dismissed" ? { result: "Dismissed. Nothing was changed." } : {}) })
      .eq("id", id)
      .eq("status", "pending")
      .select(ACTION_COLUMNS);
    const row = ((won ?? [])[0] as ActionRow | undefined) ?? null;
    if (!row) return jsonError(409, "This change was already decided.", "already_decided");

    if (next === "approved" && valid.ok) {
      const outcome = await executeWrite(supabase, valid.name, valid.input).catch(() => ({
        content: "The change could not be made because of an unexpected error. Nothing was confirmed.",
        isError: true,
      }));
      const { data: settled } = await supabase
        .from("agent_actions")
        .update({ status: outcome.isError ? "failed" : "approved", result: outcome.content.slice(0, 2000) })
        .eq("id", id)
        .select(ACTION_COLUMNS);
      const final = ((settled ?? [])[0] as ActionRow | undefined) ?? row;
      return NextResponse.json(toActionView(final), { status: outcome.isError ? 422 : 200 });
    }
    return NextResponse.json(toActionView(row));
  } catch (e) {
    return agentsErrorResponse(e, "decide action");
  }
}
