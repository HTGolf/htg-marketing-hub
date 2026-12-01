/**
 * The assistant's agent loop. Runs on the server only.
 *
 * Each pass reads the stored conversation, calls Claude (streaming text to the browser), stores the reply,
 * runs read tools straight away and stores write tools as pending calls. It stops when Claude answers in
 * words, when a write is waiting for approval (the API route resumes it after the owner decides), or on an
 * error. Every model call goes through the spend cap and is recorded in ai_usage.
 */
import Anthropic from "@anthropic-ai/sdk";
import { logAiError, mapAiError } from "@/lib/ai/errors";
import { MODELS, type ModelKey } from "@/lib/ai/models";
import { AiApiError, getClient, getSpendStatus, recordUsage } from "@/lib/ai/run";
import { SpendCapError } from "@/lib/ai/spend-cap";
import type { ServerSupabase } from "@/lib/supabase/server";
import { MAX_TOOL_ROUNDS, buildApiMessages, currentTurnStart, pendingCalls, toolRoundsInCurrentTurn, withoutThinking } from "./history";
import { buildAssistantSystem, todayLine } from "./prompt";
import { parseToolInput, toolDefinitions } from "./tool-schemas";
import { proposeWrite, runReadTool } from "./tools";
import { insertRow, loadRows, toolResult, touchConversation } from "./store";
import { activityLabel } from "./view";
import type { StreamEvent } from "./types";

/** Same default model as the Creative Director. */
export const ASSISTANT_MODEL: ModelKey = "sonnet";
const AGENT = "assistant";
const MAX_TOKENS = 32000;

/** A failure with a message that is safe and useful to show as is. */
export class AssistantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssistantError";
  }
}

/** The user pressed Stop. Whatever was said so far has been saved. */
export class AssistantStopped extends Error {
  constructor() {
    super("Stopped");
    this.name = "AssistantStopped";
  }
}

export interface LoopContext {
  supabase: ServerSupabase;
  userId: string;
  conversationId: string;
  signal: AbortSignal;
  emit: (event: StreamEvent) => void;
}

const TOOLS = toolDefinitions();

const hasThinking = (messages: Anthropic.MessageParam[]) =>
  messages.some((m) => typeof m.content !== "string" && m.content.some((b) => b.type === "thinking" || b.type === "redacted_thinking"));

async function brandVision(supabase: ServerSupabase): Promise<string> {
  const { data, error } = await supabase.from("brand_vision").select("content").maybeSingle();
  if (error || !data) throw new AssistantError("Brand vision is missing. Add it on the Brand page.");
  return String(data.content);
}

/** One streamed model call. Text deltas go to the browser as they arrive. */
async function callModel(ctx: LoopContext, params: Anthropic.MessageStreamParams): Promise<Anthropic.Message> {
  const anthropic = getClient();
  let said = "";
  const stream = anthropic.messages.stream(params, { signal: ctx.signal });
  stream.on("text", (delta) => {
    said += delta;
    ctx.emit({ type: "text", text: delta });
  });
  try {
    return await stream.finalMessage();
  } catch (e) {
    if (ctx.signal.aborted || e instanceof Anthropic.APIUserAbortError) {
      // Bill what was used and keep what was said; the half-finished turn is otherwise dropped.
      await recordUsage(ctx.supabase, { itemId: null, agent: AGENT, model: ASSISTANT_MODEL, usage: stream.currentMessage?.usage });
      if (said.trim()) {
        await insertRow(ctx.supabase, ctx.conversationId, ctx.userId, { role: "assistant", content: [{ type: "text", text: said }] });
        await touchConversation(ctx.supabase, ctx.conversationId, ctx.userId);
      }
      throw new AssistantStopped();
    }
    // Replayed reasoning can be refused if earlier context changed (for example the brand vision was edited
    // while a change waited for approval). Retry once without it, before anything was shown.
    if (!said && e instanceof Anthropic.BadRequestError && hasThinking(params.messages)) {
      return callModel(ctx, { ...params, messages: withoutThinking(params.messages) });
    }
    const friendly = mapAiError(e);
    if (!friendly) throw e;
    logAiError(AGENT, friendly, (e as { status?: unknown }).status);
    throw new AiApiError(friendly);
  }
}

/** Runs the loop until Claude answers, a change waits for approval, or something fails (thrown). */
export async function runAssistantLoop(ctx: LoopContext): Promise<{ awaitingApproval: boolean }> {
  const { supabase, userId, conversationId } = ctx;
  const cfg = MODELS[ASSISTANT_MODEL];
  const system = buildAssistantSystem(await brandVision(supabase));

  for (;;) {
    const rows = await loadRows(supabase, conversationId, userId);
    if (pendingCalls(rows).length > 0) return { awaitingApproval: true };
    const turn = rows[currentTurnStart(rows)];
    if (!turn) return { awaitingApproval: false };

    const status = await getSpendStatus(supabase);
    if (!status.allowed) throw new SpendCapError(status.message ?? "Monthly AI spend cap reached.");

    const rounds = toolRoundsInCurrentTurn(rows);
    const message = await callModel(ctx, {
      model: cfg.id,
      max_tokens: MAX_TOKENS,
      output_config: { effort: cfg.effort },
      // Tools, role and brand vision never change, so they are cached; the date is per turn and sits after it.
      system: [
        { type: "text", text: system, cache_control: { type: "ephemeral" } },
        { type: "text", text: todayLine(new Date(turn.created_at)) },
      ],
      tools: TOOLS,
      // After MAX_TOOL_ROUNDS the model must answer with what it has.
      tool_choice: rounds >= MAX_TOOL_ROUNDS ? { type: "none" } : { type: "auto" },
      // Automatic caching of the conversation so far, so each tool round re-reads it from cache.
      cache_control: { type: "ephemeral" },
      messages: buildApiMessages(rows),
    });
    await recordUsage(supabase, { itemId: null, agent: AGENT, model: ASSISTANT_MODEL, usage: message.usage });

    const uses = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (message.stop_reason === "max_tokens" && uses.length > 0) {
      // A tool input cut off mid-way may still parse; never run it.
      const kept = message.content.filter((b) => b.type === "text");
      if (kept.length) await insertRow(supabase, conversationId, userId, { role: "assistant", content: kept });
      throw new AssistantError("The reply was cut off before it finished. Try asking for less at once.");
    }
    if (message.stop_reason === "refusal") {
      const kept = message.content.filter((b) => b.type === "text");
      if (kept.length) await insertRow(supabase, conversationId, userId, { role: "assistant", content: kept });
      throw new AssistantError("Claude declined to answer that. Try rewording it.");
    }

    await insertRow(supabase, conversationId, userId, { role: "assistant", content: message.content });
    await touchConversation(supabase, conversationId, userId);
    if (message.stop_reason !== "tool_use" || uses.length === 0) return { awaitingApproval: false };

    // Read tools run side by side; rows are stored in call order so results line up with the calls.
    const prepared = await Promise.all(
      uses.map(async (use) => {
        const parsed = parseToolInput(use.name, use.input);
        if (!parsed.ok) return { use, row: { status: "auto" as const, content: toolResult(use.id, parsed.error, true) } };
        if (parsed.kind === "read") {
          ctx.emit({ type: "activity", label: activityLabel(parsed.name, parsed.input) });
          let outcome;
          try {
            outcome = await runReadTool(supabase, parsed.name, parsed.input);
          } catch (e) {
            outcome = { content: `The lookup failed: ${e instanceof Error ? e.message : "unknown error"}`, isError: true };
          }
          return {
            use,
            row: { status: "auto" as const, tool_input: parsed.input, content: toolResult(use.id, outcome.content, outcome.isError) },
          };
        }
        const proposal = await proposeWrite(supabase, parsed.name, parsed.input);
        if (!proposal.ok) {
          return {
            use,
            row: { status: "auto" as const, tool_input: parsed.input, content: toolResult(use.id, proposal.outcome.content, true) },
          };
        }
        return { use, row: { status: "pending" as const, tool_input: parsed.input, summary: proposal.summary, content: null } };
      }),
    );
    for (const { use, row } of prepared) {
      const saved = await insertRow(supabase, conversationId, userId, {
        role: "tool_result",
        tool_use_id: use.id,
        tool_name: use.name,
        ...row,
      });
      if (row.status === "pending") ctx.emit({ type: "approval", id: saved.id });
    }
  }
}
