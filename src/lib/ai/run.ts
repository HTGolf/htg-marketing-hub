import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import type { ServerSupabase } from "@/lib/supabase/server";
import { computeCostUsd } from "./cost";
import { logAiError, mapAiError, workspaceHeaders, type FriendlyAiError } from "./errors";
import { MODELS, type ModelKey } from "./models";
import { SpendCapError, evaluateSpendCap, monthStartIso, type SpendCapStatus } from "./spend-cap";

export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigError";
  }
}

/** Shown to the team when the server has no Anthropic key. */
export const AI_NOT_CONNECTED_MESSAGE = "AI isn't connected yet. Add ANTHROPIC_API_KEY in Vercel and redeploy.";

/** True when the server has an Anthropic API key. Checked before any AI work starts. */
export function isAiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());
}

/** A Claude API failure already turned into a plain message (see ./errors). */
export class AiApiError extends Error {
  readonly friendly: FriendlyAiError;
  constructor(friendly: FriendlyAiError) {
    super(friendly.message);
    this.name = "AiApiError";
    this.friendly = friendly;
  }
}

let client: Anthropic | null = null;
/** The shared Claude client. Throws AiConfigError when the key is missing. */
export function getClient(): Anthropic {
  if (!isAiConfigured()) {
    throw new AiConfigError(AI_NOT_CONNECTED_MESSAGE);
  }
  client ??= new Anthropic({ defaultHeaders: workspaceHeaders() });
  return client;
}

/** Sum of this month's ai_usage.cost_usd versus settings.monthly_cap_usd. */
export async function getSpendStatus(supabase: ServerSupabase): Promise<SpendCapStatus> {
  const [{ data: usage, error: usageError }, { data: settings, error: settingsError }] =
    await Promise.all([
      supabase.from("ai_usage").select("cost_usd").gte("created_at", monthStartIso()),
      supabase.from("settings").select("monthly_cap_usd").maybeSingle(),
    ]);
  if (usageError) throw new Error(`Could not read AI usage: ${usageError.message}`);
  if (settingsError) throw new Error(`Could not read settings: ${settingsError.message}`);
  const spent = (usage ?? []).reduce((sum, row) => sum + Number(row.cost_usd), 0);
  const cap = Number(settings?.monthly_cap_usd ?? 200);
  return evaluateSpendCap(spent, cap);
}

/** Records one call's tokens and cost in ai_usage and returns the row id. Logging failures never fail the call. */
export async function recordUsage(
  supabase: ServerSupabase,
  args: {
    itemId: string | null;
    agent: string;
    model: ModelKey;
    usage: Partial<Anthropic.Usage> | null | undefined;
    /** Agent runs: the run this call belongs to (ai_usage.run_id, migration 0007). */
    runId?: string;
  },
): Promise<string | null> {
  const cfg = MODELS[args.model];
  const usage = args.usage ?? {};
  const tokens = {
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
  };
  const { data, error: insertError } = await supabase
    .from("ai_usage")
    .insert({
      item_id: args.itemId,
      agent: args.agent,
      model: cfg.id,
      input_tokens: tokens.inputTokens,
      output_tokens: tokens.outputTokens,
      cache_read_tokens: tokens.cacheReadTokens,
      cache_write_tokens: tokens.cacheWriteTokens,
      cost_usd: computeCostUsd(tokens, cfg.pricing),
      ...(args.runId ? { run_id: args.runId } : {}),
    })
    .select("id")
    .maybeSingle<{ id: string }>();
  if (insertError) console.error("Failed to record AI usage", insertError.message);
  return data?.id ?? null;
}

export interface RunStructuredArgs<S extends z.ZodType> {
  supabase: ServerSupabase;
  itemId: string | null;
  agent: string;
  model: ModelKey;
  /** Stable system text. Marked for prompt caching. */
  system: string;
  /** Plain text, or content blocks (text and images) for requests that include reference photos. */
  user: string | Anthropic.ContentBlockParam[];
  schema: S;
  maxTokens?: number;
}

/** Cap check -> Claude call (structured output) -> record usage -> validate. */
export async function runStructured<S extends z.ZodType>(args: RunStructuredArgs<S>): Promise<z.infer<S>> {
  return (await runStructuredWithUsage(args)).data;
}

/** runStructured, also returning the ai_usage row id of the call (null if it couldn't be recorded). */
export async function runStructuredWithUsage<S extends z.ZodType>(
  args: RunStructuredArgs<S>,
): Promise<{ data: z.infer<S>; usageId: string | null }> {
  const { supabase, itemId, agent, model, system, user, schema } = args;
  const cfg = MODELS[model];

  const status = await getSpendStatus(supabase);
  if (!status.allowed) throw new SpendCapError(status.message ?? "Monthly AI spend cap reached.");

  const anthropic = getClient();
  let response: Anthropic.Message;
  try {
    response = (await anthropic.messages.create({
    model: cfg.id,
    max_tokens: args.maxTokens ?? 16000,
    // Thinking is adaptive by default on these models; effort controls depth.
    output_config: { effort: cfg.effort, format: zodOutputFormat(schema) },
    // Cache the system prompt (role instructions + brand vision) so repeat calls reuse it.
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
  })) as Anthropic.Message;
  } catch (e) {
    const friendly = mapAiError(e);
    if (!friendly) throw e;
    logAiError(agent, friendly, (e as { status?: unknown }).status);
    throw new AiApiError(friendly);
  }

  const usageId = await recordUsage(supabase, { itemId, agent, model, usage: response.usage });

  if (response.stop_reason === "refusal") {
    throw new Error("The model declined this request. Try rewording the idea or instruction.");
  }
  if (response.stop_reason === "max_tokens") {
    throw new Error("The response was cut off before it finished. Please try again.");
  }

  const textBlock = response.content.find((b) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("The model returned no structured output.");
  }
  let json: unknown;
  try {
    json = JSON.parse(textBlock.text);
  } catch {
    throw new Error("The model returned output that was not valid JSON.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      `The model output failed validation: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    );
  }
  return { data: parsed.data, usageId };
}
