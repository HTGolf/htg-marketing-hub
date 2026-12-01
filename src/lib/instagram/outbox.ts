/**
 * The inbox's audit trail (instagram_outbox, migration 0009): one row per message sent, comment reply posted or
 * comment hidden or shown from the hub, with who did it. The row is claimed before Meta is called, keyed by the
 * browser's idempotency key (unique), so the same click can never go out twice.
 */
import type { ServerSupabase } from "@/lib/supabase/server";

export const INBOX_SETUP_MESSAGE = "Replying from the hub isn't set up yet. Run migration 0009 in Supabase (reading the inbox works without it).";

export const OUTBOX_KINDS = ["dm", "comment_reply", "comment_hide", "comment_unhide"] as const;
export type OutboxKind = (typeof OUTBOX_KINDS)[number];

export class InboxMissingError extends Error {
  constructor() {
    super(INBOX_SETUP_MESSAGE);
    this.name = "InboxMissingError";
  }
}

export function isMissingOutboxTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01" || (/instagram_outbox/.test(error.message ?? "") && /schema cache|does not exist/.test(error.message ?? ""));
}

export interface OutboxRow {
  id: string;
  kind: OutboxKind;
  target_id: string;
  text: string | null;
  idempotency_key: string;
  sent_by: string | null;
  sent_by_name: string | null;
  status: "sending" | "sent" | "failed";
  error: string | null;
  external_id: string | null;
  created_at: string;
}

const COLUMNS = "id,kind,target_id,text,idempotency_key,sent_by,sent_by_name,status,error,external_id,created_at";

export type Claim = { ok: true; id: string } | { ok: false; status: number; error: string; duplicate?: OutboxRow["status"] };

/**
 * Inserts the 'sending' row. A key that was used before answers with what happened to it instead: sent (nothing
 * to do), still sending, or failed (the browser starts a new attempt with a new key).
 */
export async function claimOutbox(
  db: ServerSupabase,
  row: { kind: OutboxKind; targetId: string; text: string | null; key: string; userId: string; userName: string | null },
): Promise<Claim> {
  const { data, error } = await db
    .from("instagram_outbox")
    .insert({ kind: row.kind, target_id: row.targetId, text: row.text, idempotency_key: row.key, sent_by: row.userId, sent_by_name: row.userName, status: "sending" })
    .select("id")
    .maybeSingle<{ id: string }>();
  if (!error && data) return { ok: true, id: data.id };
  if (isMissingOutboxTable(error)) throw new InboxMissingError();
  if (error?.code === "23505") {
    const { data: prior } = await db.from("instagram_outbox").select(COLUMNS).eq("idempotency_key", row.key).maybeSingle<OutboxRow>();
    if (prior?.status === "sent") return { ok: false, status: 200, error: "Already sent.", duplicate: "sent" };
    if (prior?.status === "failed") return { ok: false, status: 409, error: "That attempt already failed. Try again.", duplicate: "failed" };
    return { ok: false, status: 409, error: "This is already being sent.", duplicate: "sending" };
  }
  console.error("[instagram] outbox claim failed", error?.code ?? "no row");
  return { ok: false, status: 500, error: "Couldn't record the send, so nothing was sent. Please try again." };
}

export async function finishOutbox(db: ServerSupabase, id: string, result: { ok: true; externalId: string | null } | { ok: false; error: string }) {
  const patch = result.ok
    ? { status: "sent", external_id: result.externalId, error: null, updated_at: new Date().toISOString() }
    : { status: "failed", error: result.error.slice(0, 1000), updated_at: new Date().toISOString() };
  const { error } = await db.from("instagram_outbox").update(patch).eq("id", id).eq("status", "sending");
  if (error) console.error("[instagram] outbox update failed", error.code ?? "unknown");
}

/** Who sent what recently, for the activity line under a conversation or comment. */
export async function recentOutbox(db: ServerSupabase, targetIds: string[], limit = 50): Promise<OutboxRow[]> {
  const ids = [...new Set(targetIds)].slice(0, 100);
  if (!ids.length) return [];
  try {
    const { data, error } = await db.from("instagram_outbox").select(COLUMNS).in("target_id", ids).order("created_at", { ascending: false }).limit(limit);
    if (error) return [];
    return (data ?? []) as OutboxRow[];
  } catch {
    return [];
  }
}

/** True when migration 0009 has run (the pages say so otherwise, before anyone writes a reply). */
export async function outboxReady(db: ServerSupabase): Promise<boolean> {
  try {
    const { error } = await db.from("instagram_outbox").select("id").limit(1);
    return !isMissingOutboxTable(error);
  } catch {
    return true;
  }
}
