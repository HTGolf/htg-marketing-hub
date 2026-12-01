/** The saved step log -> Claude API messages, so a run resumes exactly where it stopped. Pure. */
import type Anthropic from "@anthropic-ai/sdk";
import { buildApiMessages } from "@/lib/assistant/history";
import type { StoredRow } from "@/lib/assistant/types";
import { LAST_STEP_NOTE, NUDGE_NOTE } from "./tools";
import type { StepRow } from "./types";

/** The step log as Claude API messages: the task is the user's turn, everything after it is one tool loop. */
export function toApiMessages(steps: StepRow[], lastStep: boolean): Anthropic.MessageParam[] {
  const rows = steps
    .filter((s) => s.role !== "note")
    .map((s) => ({ ...s, role: s.role === "task" ? "user" : s.role, status: s.role === "tool_result" ? "auto" : null }) as unknown as StoredRow);
  const messages = buildApiMessages(rows, 10_000);
  const last = messages[messages.length - 1];
  const extra = lastStep ? LAST_STEP_NOTE : null;
  if (last?.role === "assistant") {
    // A run never resumes on the model's own turn (prefill is not allowed); ask for the report.
    messages.push({ role: "user", content: [{ type: "text", text: extra ?? NUDGE_NOTE }] });
  } else if (last && extra) {
    const content = typeof last.content === "string" ? [{ type: "text" as const, text: last.content }] : [...last.content];
    messages[messages.length - 1] = { role: "user", content: [...(content as Anthropic.ContentBlockParam[]), { type: "text", text: extra }] };
  }
  return messages;
}

