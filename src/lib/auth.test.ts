import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH, destinationForLinkType, parseAuthHash, safeNext, validateNewPassword } from "./auth";

describe("safeNext", () => {
  it("keeps same-origin relative paths", () => {
    expect(safeNext("/items")).toBe("/items");
    expect(safeNext("/items/1?tab=a#x")).toBe("/items/1?tab=a#x");
  });
  it("falls back to / for missing or empty values", () => {
    expect(safeNext(null)).toBe("/");
    expect(safeNext(undefined)).toBe("/");
    expect(safeNext("")).toBe("/");
  });
  it("rejects absolute, protocol-relative and scheme URLs", () => {
    expect(safeNext("https://evil.com")).toBe("/");
    expect(safeNext("//evil.com")).toBe("/");
    expect(safeNext("/\\evil.com")).toBe("/");
    expect(safeNext("javascript:alert(1)")).toBe("/");
    expect(safeNext("items")).toBe("/");
  });
  it("rejects control characters and backslashes", () => {
    expect(safeNext("/a\nb")).toBe("/");
    expect(safeNext("/a\\b")).toBe("/");
  });
});

describe("validateNewPassword", () => {
  it("rejects passwords shorter than the minimum", () => {
    expect(validateNewPassword("a".repeat(MIN_PASSWORD_LENGTH - 1), "a".repeat(MIN_PASSWORD_LENGTH - 1))).toMatch(
      /at least 10/,
    );
  });
  it("accepts exactly the minimum length when confirmed", () => {
    const pw = "a".repeat(MIN_PASSWORD_LENGTH);
    expect(validateNewPassword(pw, pw)).toBeNull();
  });
  it("rejects a mismatched confirmation", () => {
    expect(validateNewPassword("a".repeat(12), "b".repeat(12))).toMatch(/do not match/);
  });
});

describe("parseAuthHash", () => {
  it("parses an invite fragment", () => {
    expect(parseAuthHash("#access_token=a.b.c&refresh_token=r1&expires_in=3600&token_type=bearer&type=invite")).toEqual({
      kind: "session",
      accessToken: "a.b.c",
      refreshToken: "r1",
      type: "invite",
    });
  });
  it("parses a recovery fragment without a leading #", () => {
    expect(parseAuthHash("access_token=a&refresh_token=r&type=recovery")).toMatchObject({
      kind: "session",
      type: "recovery",
    });
  });
  it("reports an error fragment", () => {
    expect(parseAuthHash("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid")).toEqual({
      kind: "error",
      message: "Email link is invalid",
    });
  });
  it("returns none for empty input", () => {
    expect(parseAuthHash("")).toEqual({ kind: "none" });
    expect(parseAuthHash("#")).toEqual({ kind: "none" });
    expect(parseAuthHash(null)).toEqual({ kind: "none" });
  });
  it("returns none for junk or partial tokens", () => {
    expect(parseAuthHash("#%%%junk&&=")).toEqual({ kind: "none" });
    expect(parseAuthHash("#access_token=only")).toEqual({ kind: "none" });
  });
});

describe("destinationForLinkType", () => {
  it("sends invite and recovery to set-password, others home", () => {
    expect(destinationForLinkType("invite")).toBe("/set-password");
    expect(destinationForLinkType("recovery")).toBe("/set-password");
    expect(destinationForLinkType("magiclink")).toBe("/");
    expect(destinationForLinkType(null)).toBe("/");
  });
});
