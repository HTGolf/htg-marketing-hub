import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH, safeNext, validateNewPassword } from "./auth";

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
