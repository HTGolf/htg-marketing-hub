import type { CallStatus } from "./types";

export type Decision = "approve" | "decline";

export type DecisionResult =
  | { ok: true; next: "approved" | "declined" }
  | { ok: false; status: number; message: string };

const ALREADY: Record<Exclude<CallStatus, "pending">, string> = {
  approved: "This change was already approved.",
  failed: "This change was already approved.",
  declined: "This change was already declined.",
  skipped: "This change is no longer waiting: the chat moved on.",
  auto: "There is nothing to approve here.",
};

/**
 * The only allowed transitions are pending -> approved and pending -> declined. Anything else (a second
 * click, a replayed request, a call that expired) is refused. The database update repeats this check
 * atomically (`status = 'pending'` in the WHERE clause), so two racing approvals cannot both win.
 */
export function decideCall(status: CallStatus | null, decision: Decision): DecisionResult {
  if (status === "pending") return { ok: true, next: decision === "approve" ? "approved" : "declined" };
  if (status === null) return { ok: false, status: 404, message: "Change not found." };
  return { ok: false, status: 409, message: ALREADY[status] };
}

/** After an approved call has run. */
export function settleCall(succeeded: boolean): "approved" | "failed" {
  return succeeded ? "approved" : "failed";
}

/**
 * Only the user who owns the conversation may decide its calls. RLS enforces this in the database too;
 * this is the app-level check that runs first.
 */
export function canDecide(
  row: { user_id: string; conversation_id: string } | null,
  conversation: { id: string; user_id: string } | null,
  userId: string,
): boolean {
  return Boolean(
    row && conversation && row.user_id === userId && conversation.user_id === userId && row.conversation_id === conversation.id,
  );
}

/** Tool result text the model sees when the user declines. */
export const DECLINED_RESULT = "The user declined this change. Nothing was changed. Do not propose it again unless they ask.";

/** Tool result text for a pending call the user skipped by sending a new message instead. */
export const SKIPPED_RESULT =
  "Not approved: the user sent a new message instead of approving, so nothing was changed. Do not retry unless they ask.";
