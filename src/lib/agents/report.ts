/** An agent's saved report as the assistant reads it (the get_agent_report tool). Reads only. */
import type { ServerSupabase } from "@/lib/supabase/server";
import { AGENTS } from "./registry";
import { STATUS_LABEL } from "./state";
import { AgentsMissingError, getRun, itemTitles, listActions } from "./store";


export async function agentReportForAssistant(db: ServerSupabase, runId: string): Promise<{ content: string; isError: boolean }> {
  try {
    const run = await getRun(db, runId);
    if (!run) return { content: "No agent run with that id. The link on the report page ends with the run id.", isError: true };
    const [actions, titles] = await Promise.all([listActions(db, { runId: run.id }), itemTitles(db, [run.item_id])]);
    return {
      content: JSON.stringify({
        agent: AGENTS[run.agent_id]?.name ?? run.agent_id,
        run_id: run.id,
        link: `/agents/runs/${run.id}`,
        status: STATUS_LABEL[run.status],
        trigger: run.trigger === "schedule" ? "scheduled" : "on demand",
        task: run.task,
        item: run.item_id ? { id: run.item_id, title: titles[run.item_id] ?? null } : null,
        ran_at: run.started_at ?? run.created_at,
        finished_at: run.finished_at,
        note: run.note,
        report: run.report ?? "No report was saved for this run.",
        proposed_changes: actions.map((a) => ({
          change: `${a.summary.title}${a.summary.target ? `: ${a.summary.target}` : ""}`,
          lines: a.summary.lines,
          status: a.status,
          decided_by: a.decided_by_name,
          result: a.result,
        })),
      }),
      isError: false,
    };
  } catch (e) {
    if (e instanceof AgentsMissingError) return { content: "Agents aren't set up yet (migration 0007 has not been run).", isError: true };
    return { content: "Could not read that agent report.", isError: true };
  }
}
