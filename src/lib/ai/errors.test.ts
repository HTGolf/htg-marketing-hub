import { describe, expect, it } from "vitest";
import { APIConnectionError, APIError } from "@anthropic-ai/sdk";
import { AI_ERROR_MESSAGES, mapAiError, workspaceHeaders } from "./errors";

function apiError(status: number, message: string, type = "invalid_request_error") {
  const headers = new Headers({ "request-id": "req_test123" });
  return APIError.generate(status, { type: "error", error: { type, message } }, undefined, headers);
}

describe("mapAiError", () => {
  it("explains the workspace error in plain words", () => {
    const e = apiError(
      400,
      "This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use.",
    );
    const out = mapAiError(e);
    expect(out?.kind).toBe("workspace");
    expect(out?.message).toBe(AI_ERROR_MESSAGES.workspace);
    expect(out?.message).not.toMatch(/[{}]/);
    expect(out?.requestId).toBe("req_test123");
  });

  it("maps auth, permission, rate limit and overload", () => {
    expect(mapAiError(apiError(401, "invalid x-api-key", "authentication_error"))?.kind).toBe("invalidKey");
    expect(mapAiError(apiError(403, "no access", "permission_error"))?.kind).toBe("permission");
    expect(mapAiError(apiError(429, "slow down", "rate_limit_error"))?.kind).toBe("rateLimit");
    expect(mapAiError(apiError(529, "Overloaded", "overloaded_error"))?.kind).toBe("overloaded");
    expect(mapAiError(apiError(500, "boom", "api_error"))?.kind).toBe("overloaded");
    expect(AI_ERROR_MESSAGES.overloaded).toMatch(/try again in a minute/);
  });

  it("recognises a low credit balance", () => {
    expect(mapAiError(apiError(400, "Your credit balance is too low to access the Anthropic API."))?.kind).toBe("credit");
  });

  it("falls back to a generic message for other API errors", () => {
    const out = mapAiError(apiError(400, "messages: field required"));
    expect(out?.kind).toBe("generic");
    expect(out?.message).toBe(AI_ERROR_MESSAGES.generic);
  });

  it("handles connection failures and ignores non-API errors", () => {
    expect(mapAiError(new APIConnectionError({ message: "fetch failed" }))?.kind).toBe("connection");
    expect(mapAiError(new Error("Item not found."))).toBeNull();
    expect(mapAiError("nope")).toBeNull();
  });
});

describe("workspaceHeaders", () => {
  it("sends the header only when the env var is set", () => {
    expect(workspaceHeaders({})).toEqual({});
    expect(workspaceHeaders({ ANTHROPIC_WORKSPACE_ID: "  " })).toEqual({});
    expect(workspaceHeaders({ ANTHROPIC_WORKSPACE_ID: "wrkspc_fake" })).toEqual({ "anthropic-workspace-id": "wrkspc_fake" });
  });
});
