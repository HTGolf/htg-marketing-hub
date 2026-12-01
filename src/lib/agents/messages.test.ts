import { describe, expect, it } from "vitest";
import { toApiMessages } from "./messages";
import { LAST_STEP_NOTE, NUDGE_NOTE } from "./tools";
import type { StepRow } from "./types";

let seq = 0;
const row = (p: Partial<StepRow>): StepRow => ({
  id: `s${++seq}`,
  seq,
  run_id: "r",
  role: "task",
  content: null,
  tool_use_id: null,
  tool_name: null,
  tool_input: null,
  label: null,
  is_error: false,
  created_at: "2026-12-01T00:00:00Z",
  ...p,
});

describe("resume from the saved step log", () => {
  const task = row({ role: "task", content: [{ type: "text", text: "TASK\nDevelop it" }] });
  const call = row({
    role: "assistant",
    content: [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "tool_use", id: "t1", name: "get_item", input: { id: "x" } },
      { type: "tool_use", id: "t2", name: "list_calendar", input: {} },
    ],
  });
  const r1 = row({ role: "tool_result", tool_use_id: "t1", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] });
  const note = row({ role: "note", label: "Something for the log only" });

  it("rebuilds the loop: task, the model's turn with its reasoning, then every result in call order", () => {
    const r2 = row({ role: "tool_result", tool_use_id: "t2", content: [{ type: "tool_result", tool_use_id: "t2", content: "[]" }] });
    const msgs = toApiMessages([task, call, r2, note, r1], false);
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect((msgs[1].content as { type: string }[])[0].type).toBe("thinking");
    expect((msgs[2].content as { tool_use_id: string }[]).map((b) => b.tool_use_id)).toEqual(["t1", "t2"]);
  });

  it("a step interrupted before all results were saved still gives every call a result", () => {
    const msgs = toApiMessages([task, call, r1], false);
    const results = msgs[2].content as { tool_use_id: string; is_error?: boolean }[];
    expect(results).toHaveLength(2);
    expect(results[1]).toMatchObject({ tool_use_id: "t2", is_error: true });
  });

  it("the last step adds the finish note after the results; a run never resumes on the model's turn", () => {
    const last = toApiMessages([task, call, r1], true);
    const blocks = last[last.length - 1].content as { type: string; text?: string }[];
    expect(blocks[blocks.length - 1]).toEqual({ type: "text", text: LAST_STEP_NOTE });
    const spoke = row({ role: "assistant", content: [{ type: "text", text: "Here is what I think." }] });
    const after = toApiMessages([task, spoke], false);
    expect(after[after.length - 1]).toEqual({ role: "user", content: [{ type: "text", text: NUDGE_NOTE }] });
  });
});
