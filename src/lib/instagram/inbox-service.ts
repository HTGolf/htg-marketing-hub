/**
 * What the inbox API routes do: send a direct message, reply to a comment, hide or show a comment (each recorded
 * in instagram_outbox and claimed once by its idempotency key), and draft a reply with the AI. Server only.
 *
 * Every function here runs only from a route handler after a signed-in person clicked; none is called by a page
 * load, the cron or the agents. A draft only fills the reply box: nothing the model writes is ever sent by itself.
 */
import { NextResponse } from "next/server";
import { errorResponse, jsonError } from "@/lib/api-route";
import { HELPER_MODEL } from "@/lib/ai/helpers";
import { AI_NOT_CONNECTED_MESSAGE, AiConfigError, isAiConfigured, runStructuredWithUsage } from "@/lib/ai/run";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { inboxAccount, loadComments, loadThread, prepareDm, replyToComment, sendDm, setCommentHidden, type InboxAccount, type SendResult } from "./inbox";
import { DRAFT_AGENT, cleanDraft, commentDraftPrompt, dmDraftPrompt, draftSchema, draftSystem } from "./inbox-draft";
import { checkCommentText, checkDmText, findComment, replyWindow } from "./inbox-parse";
import { InboxMissingError, claimOutbox, finishOutbox, type OutboxKind } from "./outbox";
import { nameFromEmail } from "./store";

export type InboxUser = { ok: true; supabase: ServerSupabase; userId: string; userName: string | null } | { ok: false; response: NextResponse };

export async function requireInboxUser(): Promise<InboxUser> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, response: jsonError(401, "Not signed in") };
  return { ok: true, supabase, userId: data.user.id, userName: nameFromEmail(data.user.email) };
}

export async function connectedAccount(): Promise<Extract<InboxAccount, { ok: true }> | NextResponse> {
  const a = await inboxAccount();
  if (!a.ok) return jsonError(503, a.reason, "not_connected");
  return a;
}

/** Claim the audit row, do the outward action once, record the result. */
async function once(
  user: Extract<InboxUser, { ok: true }>,
  row: { kind: OutboxKind; targetId: string; text: string | null; key: string },
  act: () => Promise<SendResult>,
): Promise<NextResponse> {
  let claim;
  try {
    claim = await claimOutbox(user.supabase, { ...row, userId: user.userId, userName: user.userName });
  } catch (e) {
    if (e instanceof InboxMissingError) return jsonError(503, e.message, "setup");
    throw e;
  }
  if (!claim.ok) {
    if (claim.duplicate === "sent") return NextResponse.json({ ok: true, duplicate: true });
    return jsonError(claim.status, claim.error, claim.duplicate ? "duplicate" : undefined);
  }
  const result = await act();
  await finishOutbox(user.supabase, claim.id, result.ok ? { ok: true, externalId: result.messageId } : { ok: false, error: result.error });
  if (!result.ok) return jsonError(result.status, result.error, result.maybeSent ? "maybe_sent" : "meta");
  return NextResponse.json({ ok: true, id: result.messageId });
}

export async function sendDirectMessage(user: Extract<InboxUser, { ok: true }>, input: { conversationId: string; text: string; key: string }): Promise<NextResponse> {
  const text = checkDmText(input.text);
  if (!text.ok) return jsonError(400, text.error);
  const a = await connectedAccount();
  if (a instanceof NextResponse) return a;
  // The window and the recipient are checked against Meta right now, before anything is recorded or sent.
  const ready = await prepareDm(a, input.conversationId);
  if (!ready.ok) return jsonError(ready.status, ready.error, ready.status === 409 ? "window" : "meta");
  return once(user, { kind: "dm", targetId: input.conversationId, text: text.text, key: input.key }, () => sendDm(a, ready.thread, text.text));
}

export async function replyComment(user: Extract<InboxUser, { ok: true }>, input: { commentId: string; text: string; key: string }): Promise<NextResponse> {
  const text = checkCommentText(input.text);
  if (!text.ok) return jsonError(400, text.error);
  const a = await connectedAccount();
  if (a instanceof NextResponse) return a;
  const loaded = await loadComments(a);
  if (!loaded.ok) return jsonError(502, loaded.reason, "meta");
  const found = findComment(loaded.data, input.commentId);
  if (!found) return jsonError(404, "That comment isn't in the recent posts any more. Refresh and try again.");
  const top = found.parent ?? found.comment;
  if (top.hidden) return jsonError(409, "Instagram doesn't allow replies to a hidden comment. Show it first.");
  return once(user, { kind: "comment_reply", targetId: input.commentId, text: text.text, key: input.key }, () => replyToComment(a, top.id, text.text));
}

export async function hideComment(user: Extract<InboxUser, { ok: true }>, input: { commentId: string; hide: boolean; key: string }): Promise<NextResponse> {
  const a = await connectedAccount();
  if (a instanceof NextResponse) return a;
  const loaded = await loadComments(a);
  if (!loaded.ok) return jsonError(502, loaded.reason, "meta");
  const found = findComment(loaded.data, input.commentId);
  if (!found) return jsonError(404, "That comment isn't in the recent posts any more. Refresh and try again.");
  if (found.comment.fromMe) return jsonError(409, "Instagram always shows the account's own comments, so they can't be hidden.");
  return once(user, { kind: input.hide ? "comment_hide" : "comment_unhide", targetId: input.commentId, text: null, key: input.key }, () =>
    setCommentHidden(a, input.commentId, input.hide),
  );
}

/**
 * A suggested reply, on an explicit click only: cheapest model, brand voice, through the spend cap and ai_usage.
 * The customer's words are passed as data. The answer goes back to the reply box and nowhere else.
 */
export async function draftReply(
  user: Extract<InboxUser, { ok: true }>,
  input: { kind: "dm"; conversationId: string } | { kind: "comment"; commentId: string },
): Promise<NextResponse> {
  try {
    if (!isAiConfigured()) throw new AiConfigError(AI_NOT_CONNECTED_MESSAGE);
    const a = await connectedAccount();
    if (a instanceof NextResponse) return a;
    let prompt: string;
    if (input.kind === "dm") {
      const thread = await loadThread(a, input.conversationId);
      if (!thread.ok) return jsonError(502, thread.reason, "meta");
      const w = replyWindow(thread.data.lastCustomerAt);
      if (!w.open) return jsonError(409, `No draft: ${w.reason}`, "window");
      if (!thread.data.messages.some((m) => !m.fromMe)) return jsonError(409, "There's no message from the customer to reply to.");
      prompt = dmDraftPrompt({ username: thread.data.username, messages: thread.data.messages });
    } else {
      const loaded = await loadComments(a);
      if (!loaded.ok) return jsonError(502, loaded.reason, "meta");
      const found = findComment(loaded.data, input.commentId);
      if (!found) return jsonError(404, "That comment isn't in the recent posts any more. Refresh and try again.");
      prompt = commentDraftPrompt({ caption: found.media.caption, comment: found.comment, parent: found.parent });
    }
    const { data: vision } = await user.supabase.from("brand_vision").select("content").maybeSingle<{ content: string }>();
    const out = await runStructuredWithUsage({
      supabase: user.supabase,
      itemId: null,
      agent: DRAFT_AGENT,
      model: HELPER_MODEL,
      system: draftSystem(vision?.content),
      user: prompt,
      schema: draftSchema,
      maxTokens: 2000,
    });
    const draft = cleanDraft(out.data.reply, input.kind);
    if (!draft) return jsonError(502, "The draft came back empty. Try again, or write the reply yourself.");
    return NextResponse.json({ draft });
  } catch (e) {
    return errorResponse(e, "instagram draft");
  }
}
