/**
 * The hook for alerts outside the hub (Telegram later). Every place that should alert someone calls notify();
 * today it does nothing. To add a channel, send the event from here; callers never change.
 */
import type { AgentId } from "./registry";

export type AgentEvent =
  | { type: "run_finished"; runId: string; agentId: AgentId; status: "done" | "failed" | "skipped"; summary?: string | null }
  | { type: "approval_needed"; runId: string; agentId: AgentId; actionId: string; title: string }
  | { type: "budget_reached"; runId: string; agentId: AgentId; message: string };

export async function notify(event: AgentEvent): Promise<void> {
  void event;
}
