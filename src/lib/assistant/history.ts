/**
 * Turns stored rows into the `messages` array for the Claude API. Pure.
 *
 * The history is kept append-only from the model's point of view:
 * - Thinking blocks from earlier turns are dropped (a leading run, which the API allows); those from the
 *   current turn are sent back unchanged, so a tool loop keeps its reasoning.
 * - The history window is decided from the rows before the current user message only, so it stays the same
 *   for every request of one turn (including continuations after an approval).
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { StoredRow } from "./types";

/** Older messages beyond this are left out, to keep the cost of long chats in check. */
export const MAX_HISTORY_MESSAGES = 30;
/** Model calls that may use tools for one user message; after that the model must answer in words. */
export const MAX_TOOL_ROUNDS = 8;

type Block = Anthropic.ContentBlockParam;

const NO_RESULT = "No result was recorded for this call (it was interrupted). Nothing was changed.";

function blocksOf(row: StoredRow): Block[] {
  return Array.isArray(row.content) ? (row.content as Block[]) : [];
}

/** Index of the row that starts the current turn (the last user message), or -1. */
export function currentTurnStart(rows: StoredRow[]): number {
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].role === "user") return i;
  return -1;
}

/** Model calls made so far for the current user message that ended in tool use. */
export function toolRoundsInCurrentTurn(rows: StoredRow[]): number {
  const start = currentTurnStart(rows);
  return rows
    .slice(start + 1)
    .filter((r) => r.role === "assistant" && blocksOf(r).some((b) => b.type === "tool_use")).length;
}

export function pendingCalls(rows: StoredRow[]): StoredRow[] {
  return rows.filter((r) => r.role === "tool_result" && r.status === "pending");
}

const isThinking = (b: Block) => b.type === "thinking" || b.type === "redacted_thinking";

/**
 * Groups rows into API messages. Every tool_use gets exactly one tool_result in the user message right after
 * it, in the same order as the calls (a missing one gets an error result), as the API requires.
 */
export function groupMessages(rows: StoredRow[]): { message: Anthropic.MessageParam; userText: boolean }[] {
  const out: { message: Anthropic.MessageParam; userText: boolean }[] = [];
  const results = new Map<string, Block>();
  for (const r of rows) {
    if (r.role === "tool_result" && r.tool_use_id) {
      const block = blocksOf(r)[0];
      if (block) results.set(r.tool_use_id, block);
    }
  }
  for (const r of rows) {
    if (r.role === "user") {
      const content = blocksOf(r);
      if (content.length) out.push({ message: { role: "user", content }, userText: true });
    } else if (r.role === "assistant") {
      const content = blocksOf(r);
      if (!content.length) continue;
      out.push({ message: { role: "assistant", content }, userText: false });
      const uses = content.filter((b): b is Anthropic.ToolUseBlockParam => b.type === "tool_use");
      if (uses.length) {
        out.push({
          message: {
            role: "user",
            content: uses.map(
              (u) => results.get(u.id) ?? { type: "tool_result", tool_use_id: u.id, is_error: true, content: NO_RESULT },
            ),
          },
          userText: false,
        });
      }
    }
  }
  return out;
}

/** Keeps the last `max` messages before the current turn, starting on a user's own message. */
export function trimHistory<T extends { userText: boolean }>(prior: T[], max = MAX_HISTORY_MESSAGES): T[] {
  if (prior.length <= max) return prior;
  for (let s = prior.length - max; s < prior.length; s++) if (prior[s].userText) return prior.slice(s);
  return [];
}

export function buildApiMessages(rows: StoredRow[], max = MAX_HISTORY_MESSAGES): Anthropic.MessageParam[] {
  const grouped = groupMessages(rows);
  let turn = -1;
  for (let i = grouped.length - 1; i >= 0; i--) {
    if (grouped[i].userText) {
      turn = i;
      break;
    }
  }
  const prior = (turn === -1 ? [] : grouped.slice(0, turn))
    .map((g) => {
      if (g.message.role !== "assistant" || typeof g.message.content === "string") return g;
      return { ...g, message: { ...g.message, content: g.message.content.filter((b) => !isThinking(b)) } };
    })
    .filter((g) => typeof g.message.content === "string" || g.message.content.length > 0);
  const current = turn === -1 ? grouped : grouped.slice(turn);
  return [...trimHistory(prior, max), ...current].map((g) => g.message);
}

/** All thinking blocks removed: the fallback when the API rejects replayed reasoning. */
export function withoutThinking(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  return messages
    .map((m) =>
      typeof m.content === "string" || m.role !== "assistant" ? m : { ...m, content: m.content.filter((b) => !isThinking(b)) },
    )
    .filter((m) => typeof m.content === "string" || m.content.length > 0);
}

/** "How did ads do this week?" -> a short conversation title. */
export function titleFrom(text: string, max = 60): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "New chat";
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, "")}…`;
}
