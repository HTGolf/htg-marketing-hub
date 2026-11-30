/**
 * Turns failures from the Claude API into short, plain messages for the team.
 * Raw API bodies never reach the browser; the request id is logged on the server only.
 */

export const AI_ERROR_MESSAGES = {
  workspace:
    "Your Claude API key isn't tied to a workspace. Create a key inside a workspace in the Claude console, or add ANTHROPIC_WORKSPACE_ID in Vercel, then redeploy.",
  invalidKey: "The Claude API key was rejected. Check ANTHROPIC_API_KEY in Vercel, then redeploy.",
  permission: "The Claude API key doesn't have permission for this. Check the key's workspace and permissions in the Claude console.",
  credit: "The Claude account is out of credit. Add credit in the Claude console, then try again.",
  rateLimit: "Claude is getting too many requests right now. Wait a minute and try again.",
  overloaded: "Claude is busy right now. Please try again in a minute.",
  connection: "Couldn't reach Claude. Check the connection and try again in a minute.",
  generic: "Generation failed. Please try again.",
} as const;

export type AiErrorKind = keyof typeof AI_ERROR_MESSAGES;

export interface FriendlyAiError {
  kind: AiErrorKind;
  message: string;
  /** HTTP status the app's own route should answer with. */
  status: number;
  requestId: string | null;
}

/** Shape of the SDK's APIError that matters here (duck-typed so it is easy to test). */
interface ApiErrorLike {
  status?: unknown;
  error?: unknown;
  message?: unknown;
  requestID?: unknown;
  name?: unknown;
}

function apiMessage(e: ApiErrorLike): string {
  const body = e.error as { error?: { message?: unknown }; message?: unknown } | undefined;
  const inner = body?.error?.message ?? body?.message;
  if (typeof inner === "string") return inner;
  return typeof e.message === "string" ? e.message : "";
}

/** True when the value looks like an error that came back from the Claude API (it has an HTTP status). */
export function isApiError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const err = e as ApiErrorLike;
  if (typeof err.status === "number") return true;
  return err.name === "APIConnectionError" || err.name === "APIConnectionTimeoutError";
}

/** Maps a Claude API failure to a plain message. Returns null when `e` is not an API failure. */
export function mapAiError(e: unknown): FriendlyAiError | null {
  if (!isApiError(e)) return null;
  const err = e as ApiErrorLike;
  const status = typeof err.status === "number" ? err.status : undefined;
  const text = apiMessage(err).toLowerCase();
  const requestId = typeof err.requestID === "string" ? err.requestID : null;
  const out = (kind: AiErrorKind, httpStatus: number): FriendlyAiError => ({
    kind,
    message: AI_ERROR_MESSAGES[kind],
    status: httpStatus,
    requestId,
  });

  if (status === undefined) return out("connection", 503);
  if (text.includes("anthropic-workspace-id") || text.includes("not scoped to a workspace")) return out("workspace", 503);
  if (text.includes("credit balance")) return out("credit", 503);
  if (status === 401) return out("invalidKey", 503);
  if (status === 403) return out("permission", 503);
  if (status === 429) return out("rateLimit", 503);
  if (status === 529 || status >= 500) return out("overloaded", 503);
  return out("generic", 502);
}

/** Server-side log line for an API failure: status, kind and request id only, never the key or body. */
export function logAiError(where: string, friendly: FriendlyAiError, status?: unknown) {
  console.error(
    `[ai] ${where} failed: kind=${friendly.kind} status=${typeof status === "number" ? status : "none"} request_id=${friendly.requestId ?? "none"}`,
  );
}

/** Headers added to every Claude API request. ANTHROPIC_WORKSPACE_ID is optional. */
export function workspaceHeaders(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const id = env.ANTHROPIC_WORKSPACE_ID?.trim();
  return id ? { "anthropic-workspace-id": id } : {};
}
