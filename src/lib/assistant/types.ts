/** Shapes shared by the assistant's server code, its API route and the chat UI. Plain JSON only. */

export type Role = "user" | "assistant" | "tool_result";

/**
 * auto: a read tool that ran by itself. pending: a write waiting for the owner. approved: approved and run
 * (or running, until `content` is set). declined: the owner said no. skipped: the owner moved on without
 * deciding. failed: approved, but the change could not be made.
 */
export type CallStatus = "auto" | "pending" | "approved" | "declined" | "skipped" | "failed";

/** One row of assistant_messages, as the app reads it. `content` holds Claude API content blocks. */
export interface StoredRow {
  id: string;
  seq: number;
  conversation_id: string;
  user_id: string;
  role: Role;
  content: unknown[] | null;
  tool_use_id: string | null;
  tool_name: string | null;
  tool_input: Record<string, unknown> | null;
  status: CallStatus | null;
  summary: ChangeSummary | null;
  decided_at: string | null;
  created_at: string;
}

export const ROW_COLUMNS =
  "id,seq,conversation_id,user_id,role,content,tool_use_id,tool_name,tool_input,status,summary,decided_at,created_at";

export interface ConversationRow {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

/** What an approval card shows: exactly what will change. */
export interface ChangeLine {
  label: string;
  /** Present for updates: the value before the change ("" or null shows as empty). */
  from?: string | null;
  to: string | null;
}

export interface ChangeSummary {
  /** Short verb phrase: "Add to the calendar", "Update item". */
  title: string;
  /** What the change is about, e.g. the item's title. */
  target?: string;
  lines: ChangeLine[];
  /** A caution shown on the card (cost, replaced sections, nothing to change). */
  warning?: string;
}

/** What the chat thread renders. */
export type ChatItem =
  | { kind: "user"; id: string; text: string }
  | { kind: "assistant"; id: string; text: string }
  | { kind: "activity"; id: string; label: string; failed: boolean }
  | {
      kind: "approval";
      id: string;
      toolName: string;
      summary: ChangeSummary;
      status: CallStatus;
      /** The outcome once decided, in plain words. */
      result: string | null;
      failed: boolean;
    };

/** Server-sent events from POST /api/assistant. */
export type StreamEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "text"; text: string }
  | { type: "activity"; label: string }
  | { type: "approval"; id: string }
  | { type: "error"; message: string; code?: string }
  | { type: "done"; awaitingApproval: boolean };
