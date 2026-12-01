import { describe, expect, it } from "vitest";
import { activityLabel, toChatItems } from "./view";
import type { StoredRow } from "./types";

const base = { conversation_id: "c", user_id: "u", tool_use_id: null, tool_name: null, tool_input: null, status: null, summary: null, decided_at: null, created_at: "" };

describe("toChatItems", () => {
  it("shows text, lookups and approval cards, and hides thinking and tool calls", () => {
    const rows: StoredRow[] = [
      { ...base, id: "1", seq: 1, role: "user", content: [{ type: "text", text: "How did ads do?" }] },
      {
        ...base,
        id: "2",
        seq: 2,
        role: "assistant",
        content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: "Checking." }, { type: "tool_use", id: "t1", name: "get_performance", input: {} }],
      },
      {
        ...base,
        id: "3",
        seq: 3,
        role: "tool_result",
        tool_use_id: "t1",
        tool_name: "get_performance",
        tool_input: { range: "30d" },
        status: "auto",
        content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }],
      },
      {
        ...base,
        id: "4",
        seq: 4,
        role: "tool_result",
        tool_use_id: "t2",
        tool_name: "create_calendar_entry",
        status: "pending",
        summary: { title: "Add to the calendar", lines: [] },
        content: null,
      },
    ];
    expect(toChatItems(rows)).toEqual([
      { kind: "user", id: "1", text: "How did ads do?" },
      { kind: "assistant", id: "2", text: "Checking." },
      { kind: "activity", id: "3", label: "Checked performance · 30 days", failed: false },
      { kind: "approval", id: "4", toolName: "create_calendar_entry", summary: { title: "Add to the calendar", lines: [] }, status: "pending", result: null, failed: false },
    ]);
  });

  it("labels lookups in plain words", () => {
    expect(activityLabel("list_calendar", { from: "2026-12-01", to: "2026-12-31" })).toBe("Checked the calendar · Dec 1 to Dec 31");
    expect(activityLabel("update_item", null)).toBe("Couldn't prepare that change");
  });
});
