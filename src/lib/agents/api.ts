/** Shared pieces of the agents API routes and pages. Server only. */
import { NextResponse } from "next/server";
import type { ServerSupabase } from "@/lib/supabase/server";
import { AGENTS_SETUP_MESSAGE, AgentsMissingError, getRun, itemTitles, listActions, loadSteps } from "./store";
import type { RunView } from "./types";
import { toRunView } from "./view";

export const jsonError = (status: number, error: string, code?: string) => NextResponse.json({ error, ...(code ? { code } : {}) }, { status });

export function agentsErrorResponse(e: unknown, where: string): NextResponse {
  if (e instanceof AgentsMissingError) return jsonError(503, AGENTS_SETUP_MESSAGE, "setup");
  console.error(`[agents] ${where} failed`, e instanceof Error ? e.name : typeof e);
  return jsonError(500, "Something went wrong. Please try again.");
}

export async function loadRunView(db: ServerSupabase, runId: string, userId: string | null): Promise<RunView | null> {
  const run = await getRun(db, runId);
  if (!run) return null;
  const [steps, actions, titles] = await Promise.all([loadSteps(db, run.id), listActions(db, { runId: run.id }), itemTitles(db, [run.item_id])]);
  return toRunView(run, steps, actions, run.item_id ? (titles[run.item_id] ?? null) : null, userId);
}

/** "sam" from "sam@example.com". */
export function nameFromEmail(email: string | null | undefined): string | null {
  const name = (email ?? "").split("@")[0]?.trim();
  return name ? name.slice(0, 120) : null;
}
