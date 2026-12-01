/**
 * Database access for assistant chats. Every query filters by the signed-in user's id as well as relying on
 * row level security, so a conversation is only ever read or written by its owner.
 */
import type { ServerSupabase } from "@/lib/supabase/server";
import { SKIPPED_RESULT } from "./approval";
import { ROW_COLUMNS, type ChangeSummary, type ConversationRow, type StoredRow } from "./types";

export const ASSISTANT_SETUP_MESSAGE = "The assistant isn't set up yet. Run migration 0003 in Supabase.";

export async function listConversations(supabase: ServerSupabase, userId: string, limit = 50) {
  return supabase
    .from("assistant_conversations")
    .select("id,title,updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(limit);
}

export async function getConversation(supabase: ServerSupabase, id: string, userId: string): Promise<ConversationRow | null> {
  const { data } = await supabase
    .from("assistant_conversations")
    .select("id,user_id,title,created_at,updated_at")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle<ConversationRow>();
  return data ?? null;
}

export async function createConversation(supabase: ServerSupabase, userId: string, title: string): Promise<ConversationRow> {
  const { data, error } = await supabase
    .from("assistant_conversations")
    .insert({ user_id: userId, title })
    .select("id,user_id,title,created_at,updated_at")
    .single<ConversationRow>();
  if (error || !data) throw new Error(error?.message ?? "Could not start a chat");
  return data;
}

export async function touchConversation(supabase: ServerSupabase, id: string, userId: string) {
  await supabase.from("assistant_conversations").update({ updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
}

export async function loadRows(supabase: ServerSupabase, conversationId: string, userId: string): Promise<StoredRow[]> {
  const { data, error } = await supabase
    .from("assistant_messages")
    .select(ROW_COLUMNS)
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .order("seq", { ascending: true });
  if (error) throw new Error(`Could not read the chat: ${error.message}`);
  return (data ?? []) as unknown as StoredRow[];
}

export interface NewRow {
  role: StoredRow["role"];
  content: unknown[] | null;
  tool_use_id?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  status?: StoredRow["status"];
  summary?: ChangeSummary;
}

export async function insertRow(supabase: ServerSupabase, conversationId: string, userId: string, row: NewRow): Promise<StoredRow> {
  const { data, error } = await supabase
    .from("assistant_messages")
    .insert({ conversation_id: conversationId, user_id: userId, ...row })
    .select(ROW_COLUMNS)
    .single();
  if (error || !data) throw new Error(`Could not save the chat: ${error?.message ?? "unknown error"}`);
  return data as unknown as StoredRow;
}

export function toolResult(toolUseId: string, content: string, isError: boolean) {
  return [{ type: "tool_result", tool_use_id: toolUseId, content, ...(isError ? { is_error: true } : {}) }];
}

/** Calls still waiting when the user writes a new message are closed as skipped, so they can't be approved later. */
export async function skipPendingCalls(supabase: ServerSupabase, conversationId: string, userId: string) {
  const { data } = await supabase
    .from("assistant_messages")
    .select("id,tool_use_id")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .eq("status", "pending");
  for (const row of data ?? []) {
    await supabase
      .from("assistant_messages")
      .update({ status: "skipped", decided_at: new Date().toISOString(), content: toolResult(String(row.tool_use_id), SKIPPED_RESULT, false) })
      .eq("id", row.id)
      .eq("user_id", userId)
      .eq("status", "pending");
  }
}
