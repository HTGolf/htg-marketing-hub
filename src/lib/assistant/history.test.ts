import { describe, expect, it } from "vitest";
import {
  MAX_HISTORY_MESSAGES,
  buildApiMessages,
  groupMessages,
  pendingCalls,
  titleFrom,
  toolRoundsInCurrentTurn,
  trimHistory,
  withoutThinking,
} from "./history";
import type { StoredRow } from "./types";

let seq = 0;
function row(role: StoredRow["role"], content: unknown[] | null, extra: Partial<StoredRow> = {}): StoredRow {
  seq += 1;
  return {
    id: `r${seq}`,
    seq,
    conversation_id: "c1",
    user_id: "u1",
    role,
    content,
    tool_use_id: null,
    tool_name: null,
    tool_input: null,
    status: null,
    summary: null,
    decided_at: null,
    created_at: "2026-11-30T18:00:00Z",
    ...extra,
  };
}
const user = (text: string) => row("user", [{ type: "text", text }]);
const thinking = { type: "thinking", thinking: "", signature: "sig" };
const say = (text: string, ...more: unknown[]) => row("assistant", [thinking, { type: "text", text }, ...more]);
const use = (id: string, name = "get_performance") => ({ type: "tool_use", id, name, input: {} });
const result = (id: string, text: string, status: StoredRow["status"] = "auto") =>
  row("tool_result", [{ type: "tool_result", tool_use_id: id, content: text }], { tool_use_id: id, tool_name: "get_performance", status });

describe("groupMessages", () => {
  it("puts all results for one assistant message into one user message, in call order", () => {
    const rows = [user("Hi"), say("Checking", use("a"), use("b")), result("b", "B"), result("a", "A")];
    const out = groupMessages(rows).map((g) => g.message);
    expect(out).toHaveLength(3);
    expect(out[2]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "a", content: "A" },
        { type: "tool_result", tool_use_id: "b", content: "B" },
      ],
    });
  });

  it("answers a call that has no stored result with an error result", () => {
    const out = groupMessages([user("Hi"), say("Checking", use("a"))]).map((g) => g.message);
    expect(out[2].content).toEqual([expect.objectContaining({ type: "tool_result", tool_use_id: "a", is_error: true })]);
  });
});

describe("buildApiMessages", () => {
  it("drops thinking from earlier turns and keeps it in the current one", () => {
    const rows = [user("One"), say("First"), user("Two"), say("Looking", use("a")), result("a", "{}")];
    const out = buildApiMessages(rows);
    expect(out[1]).toEqual({ role: "assistant", content: [{ type: "text", text: "First" }] });
    expect(out[3].content).toEqual([thinking, { type: "text", text: "Looking" }, use("a")]);
  });

  it("keeps the window the same for every request of one turn", () => {
    const rows: StoredRow[] = [];
    for (let i = 0; i < 25; i++) rows.push(user(`q${i}`), say(`a${i}`));
    rows.push(user("now"), say("Looking", use("x")), result("x", "{}"));
    const first = buildApiMessages(rows);
    rows.push(say("More", use("y")), result("y", "{}"));
    const second = buildApiMessages(rows);
    // Append-only: the second request starts with exactly the first one.
    expect(second.slice(0, first.length)).toEqual(first);
    expect(second.length).toBe(first.length + 2);
    expect(first[0].role).toBe("user");
    // 30 earlier messages at most, then the current turn.
    expect(first.length).toBe(MAX_HISTORY_MESSAGES + 3);
    expect(first.at(-3)).toEqual({ role: "user", content: [{ type: "text", text: "now" }] });
  });

  it("starts a trimmed window on the user's own message, never on tool results", () => {
    const g = (userText: boolean) => ({ userText });
    expect(trimHistory([g(true), g(false), g(false), g(true), g(false)], 3)).toEqual([g(true), g(false)]);
    expect(trimHistory([g(true), g(false), g(false), g(false)], 2)).toEqual([]);
    expect(trimHistory([g(true), g(false)], 5)).toHaveLength(2);
  });
});

describe("turn bookkeeping", () => {
  it("counts tool rounds since the last user message", () => {
    const rows = [user("a"), say("x", use("1")), result("1", "{}"), user("b"), say("y", use("2")), result("2", "{}"), say("z", use("3"))];
    expect(toolRoundsInCurrentTurn(rows)).toBe(2);
    expect(toolRoundsInCurrentTurn([user("only")])).toBe(0);
  });

  it("finds calls waiting for approval", () => {
    const rows = [user("a"), say("x", use("1", "create_item")), result("1", "", "pending")];
    expect(pendingCalls(rows).map((r) => r.tool_use_id)).toEqual(["1"]);
  });

  it("can remove all thinking for a retry", () => {
    const out = withoutThinking([{ role: "assistant", content: [thinking as never] }, { role: "user", content: "hi" }]);
    expect(out).toEqual([{ role: "user", content: "hi" }]);
  });

  it("titles a chat from its first message", () => {
    expect(titleFrom("  How did   ads do this week? ")).toBe("How did ads do this week?");
    expect(titleFrom("")).toBe("New chat");
    const long = titleFrom("Draft three hook ideas for a wedge ad that leans into Harry's experience at the bunker");
    expect(long.length).toBeLessThanOrEqual(61);
    expect(long.endsWith("…")).toBe(true);
  });
});
