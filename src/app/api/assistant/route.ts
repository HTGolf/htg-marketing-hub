import { NextResponse } from "next/server";
import { z } from "zod";
import { AI_ERROR_MESSAGES, logAiError, mapAiError } from "@/lib/ai/errors";
import { AI_NOT_CONNECTED_MESSAGE, AiApiError, AiConfigError, getSpendStatus, isAiConfigured } from "@/lib/ai/run";
import { SpendCapError } from "@/lib/ai/spend-cap";
import { AssistantError, AssistantStopped, runAssistantLoop } from "@/lib/assistant/agent";
import { canDecide, decideCall, DECLINED_RESULT, settleCall } from "@/lib/assistant/approval";
import { titleFrom } from "@/lib/assistant/history";
import {
  ASSISTANT_SETUP_MESSAGE,
  createConversation,
  getConversation,
  insertRow,
  loadRows,
  skipPendingCalls,
  toolResult,
  touchConversation,
} from "@/lib/assistant/store";
import { isWriteTool } from "@/lib/assistant/tool-schemas";
import { executeWrite } from "@/lib/assistant/tools";
import { ROW_COLUMNS, type StoredRow, type StreamEvent } from "@/lib/assistant/types";
import { toChatItems } from "@/lib/assistant/view";
import { isMissingTableError } from "@/lib/calendar";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";

// Approving a plan generation runs the Creative Director inside this request.
export const maxDuration = 300;

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("message"),
    conversationId: z.guid().optional(),
    text: z.string().trim().min(1, "Write a message first").max(8000, "That message is too long"),
  }),
  z.object({ action: z.enum(["approve", "decline"]), callId: z.guid() }),
]);

const json = (status: number, error: string, code?: string) => NextResponse.json({ error, ...(code ? { code } : {}) }, { status });

/** Any failure as a plain message for the chat. Raw API bodies never reach the browser. */
function errorEvent(e: unknown): StreamEvent {
  if (e instanceof SpendCapError) return { type: "error", message: e.message, code: "spend_cap" };
  if (e instanceof AiConfigError) return { type: "error", message: e.message, code: "config" };
  if (e instanceof AiApiError) return { type: "error", message: e.message, code: e.friendly.kind };
  if (e instanceof AssistantError) return { type: "error", message: e.message };
  const friendly = mapAiError(e);
  if (friendly) {
    logAiError("assistant", friendly, (e as { status?: unknown }).status);
    return { type: "error", message: friendly.message, code: friendly.kind };
  }
  console.error("[ai] assistant failed", e instanceof Error ? e.name : typeof e);
  return { type: "error", message: AI_ERROR_MESSAGES.generic.replace("Generation", "The assistant") };
}

/** Streams server-sent events. Stop in the browser aborts the request, which aborts the model call. */
function eventStream(request: Request, run: (emit: (e: StreamEvent) => void, signal: AbortSignal) => Promise<void>) {
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort());
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (e: StreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
        } catch {
          open = false;
        }
      };
      try {
        await run(emit, abort.signal);
      } catch (e) {
        if (!(e instanceof AssistantStopped)) {
          emit(errorEvent(e));
          emit({ type: "done", awaitingApproval: false });
        }
      } finally {
        open = false;
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}

async function continueLoop(supabase: ServerSupabase, userId: string, conversationId: string, emit: (e: StreamEvent) => void, signal: AbortSignal) {
  const { awaitingApproval } = await runAssistantLoop({ supabase, userId, conversationId, signal, emit });
  emit({ type: "done", awaitingApproval });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return json(401, "Not signed in");
  const userId = auth.user.id;

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return json(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const body = parsed.data;

  // Fail fast with a plain message when the key is missing, before reading data or calling Claude.
  if (!isAiConfigured()) return json(503, AI_NOT_CONNECTED_MESSAGE, "config");

  if (body.action === "message") {
    let conversation;
    try {
      // Refuse before anything is stored when this month's cap is already reached.
      const cap = await getSpendStatus(supabase);
      if (!cap.allowed) return json(402, cap.message ?? "Monthly AI spend cap reached.", "spend_cap");

      if (body.conversationId) {
        conversation = await getConversation(supabase, body.conversationId, userId);
        if (!conversation) return json(404, "Chat not found.");
        await skipPendingCalls(supabase, conversation.id, userId);
      } else {
        conversation = await createConversation(supabase, userId, titleFrom(body.text));
      }
      await insertRow(supabase, conversation.id, userId, { role: "user", content: [{ type: "text", text: body.text }] });
      await touchConversation(supabase, conversation.id, userId);
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (isMissingTableError({ message }) || /assistant_/.test(message)) return json(503, ASSISTANT_SETUP_MESSAGE, "setup");
      return json(500, "Could not save your message. Please try again.");
    }
    const { id, title } = conversation;
    return eventStream(request, async (emit, signal) => {
      emit({ type: "conversation", id, title });
      await continueLoop(supabase, userId, id, emit, signal);
    });
  }

  // Approve or decline one stored call. The change that runs is the stored one, never anything sent here.
  const { data: found } = await supabase
    .from("assistant_messages")
    .select(ROW_COLUMNS)
    .eq("id", body.callId)
    .eq("user_id", userId)
    .eq("role", "tool_result")
    .maybeSingle();
  const row = (found as unknown as StoredRow | null) ?? null;
  const conversation = row ? await getConversation(supabase, row.conversation_id, userId) : null;
  if (!row || !canDecide(row, conversation, userId) || !row.tool_name || !isWriteTool(row.tool_name)) {
    return json(404, "Change not found.");
  }
  const decision = decideCall(row.status, body.action);
  if (!decision.ok) return json(decision.status, decision.message, "already_decided");

  // Atomic: only one request can move this call out of "pending".
  const { data: won } = await supabase
    .from("assistant_messages")
    .update({ status: decision.next, decided_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("id");
  if (!won || won.length === 0) {
    const { data: now } = await supabase.from("assistant_messages").select("status").eq("id", row.id).eq("user_id", userId).maybeSingle();
    const again = decideCall((now?.status as StoredRow["status"]) ?? null, body.action);
    return json(again.ok ? 409 : again.status, again.ok ? "This change was already decided." : again.message, "already_decided");
  }

  const toolName = row.tool_name;
  return eventStream(request, async (emit, signal) => {
    if (decision.next === "approved") {
      const outcome = await executeWrite(supabase, toolName, row.tool_input).catch(() => ({
        content: "The change could not be made because of an unexpected error. Nothing was confirmed.",
        isError: true,
      }));
      await supabase
        .from("assistant_messages")
        .update({ status: settleCall(!outcome.isError), content: toolResult(row.tool_use_id ?? "", outcome.content, outcome.isError) })
        .eq("id", row.id)
        .eq("user_id", userId);
    } else {
      await supabase
        .from("assistant_messages")
        .update({ content: toolResult(row.tool_use_id ?? "", DECLINED_RESULT, false) })
        .eq("id", row.id)
        .eq("user_id", userId);
    }
    await touchConversation(supabase, row.conversation_id, userId);
    await continueLoop(supabase, userId, row.conversation_id, emit, signal);
  });
}

/** GET /api/assistant?conversation=<id>: the thread as the chat shows it. Owner only. */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return json(401, "Not signed in");
  const id = new URL(request.url).searchParams.get("conversation") ?? "";
  if (!z.guid().safeParse(id).success) return json(404, "Chat not found.");
  const conversation = await getConversation(supabase, id, auth.user.id);
  if (!conversation) return json(404, "Chat not found.");
  const rows = await loadRows(supabase, id, auth.user.id);
  return NextResponse.json({ conversation: { id: conversation.id, title: conversation.title }, items: toChatItems(rows) });
}
