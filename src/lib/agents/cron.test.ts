import { describe, expect, it } from "vitest";
import { hashInput } from "@/lib/suggestions/hash";
import { isAuthorizedCron, skipReason } from "./cron";

describe("cron auth", () => {
  it("accepts only the exact bearer secret", () => {
    expect(isAuthorizedCron("Bearer s3cret-value-123456", "s3cret-value-123456")).toBe(true);
    expect(isAuthorizedCron("Bearer wrong", "s3cret-value-123456")).toBe(false);
    expect(isAuthorizedCron("s3cret-value-123456", "s3cret-value-123456")).toBe(false);
    expect(isAuthorizedCron(null, "s3cret-value-123456")).toBe(false);
    expect(isAuthorizedCron("Bearer ", "")).toBe(false);
  });

  it("refuses everything when no secret is configured", () => {
    expect(isAuthorizedCron("Bearer undefined", undefined)).toBe(false);
    expect(isAuthorizedCron("Bearer ", "   ")).toBe(false);
  });
});

describe("skip when unchanged", () => {
  const data = { items: [{ title: "Wedge film", status: "Idea" }] };
  const hash = hashInput({ agent: "ideas", task: "t", data });

  it("skips when the input hash equals the last finished run's", () => {
    const again = hashInput({ agent: "ideas", task: "t", data: { items: [{ status: "Idea", title: "Wedge film" }] } });
    expect(again).toBe(hash);
    expect(skipReason({}, again, { input_hash: hash, created_at: "2026-11-30T14:10:00Z" })).toMatch(/no changes since the last run \(2026-11-30\)/);
  });

  it("runs when data changed or there is no finished run yet", () => {
    const changed = hashInput({ agent: "ideas", task: "t", data: { items: [{ title: "Wedge film", status: "Planned" }] } });
    expect(skipReason({}, changed, { input_hash: hash, created_at: "2026-11-30T14:10:00Z" })).toBeNull();
    expect(skipReason({}, hash, null)).toBeNull();
  });

  it("skips with a note when there is nothing to work from", () => {
    expect(skipReason({ nothingNote: "Nothing to review." }, hash, null)).toBe("Nothing to review.");
  });
});
