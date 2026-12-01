import { describe, expect, it } from "vitest";
import { ANY_INPUT_COOLDOWN_MS, SAME_INPUT_COOLDOWN_MS, hashInput, isStale, shouldReuse, stableStringify } from "./hash";

describe("input hashing", () => {
  it("ignores key order and undefined values", () => {
    const a = { range: { from: "2026-11-01", to: "2026-11-30" }, shop: { sales: "$1.00", note: undefined }, list: [1, { b: 2, a: 1 }] };
    const b = { list: [1, { a: 1, b: 2 }], shop: { sales: "$1.00" }, range: { to: "2026-11-30", from: "2026-11-01" } };
    expect(stableStringify(a)).toBe(stableStringify(b));
    expect(hashInput(a)).toBe(hashInput(b));
    expect(hashInput(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes when any value changes, including array order", () => {
    const base = { sales: "$1,000.00", items: ["a", "b"] };
    expect(hashInput({ ...base, sales: "$1,000.01" })).not.toBe(hashInput(base));
    expect(hashInput({ ...base, items: ["b", "a"] })).not.toBe(hashInput(base));
    expect(stableStringify(null)).toBe("null");
    expect(stableStringify([undefined])).toBe("[null]");
  });

  it("is stale only when saved suggestions came from different data", () => {
    expect(isStale(null, "h1")).toBe(false);
    expect(isStale({ input_hash: "h1" }, "h1")).toBe(false);
    expect(isStale({ input_hash: "h1" }, "h2")).toBe(true);
  });
});

describe("regeneration rate limit", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const at = (msAgo: number, hash = "h1") => ({ input_hash: hash, created_at: new Date(now - msAgo).toISOString() });

  it("answers the same input from the saved set for a minute", () => {
    expect(shouldReuse(at(5_000), "h1", now)).toBe(true);
    expect(shouldReuse(at(SAME_INPUT_COOLDOWN_MS - 1), "h1", now)).toBe(true);
    expect(shouldReuse(at(SAME_INPUT_COOLDOWN_MS + 1), "h1", now)).toBe(false);
  });

  it("lets changed data through after a short guard against double clicks", () => {
    expect(shouldReuse(at(ANY_INPUT_COOLDOWN_MS - 1, "old"), "new", now)).toBe(true);
    expect(shouldReuse(at(ANY_INPUT_COOLDOWN_MS + 1, "old"), "new", now)).toBe(false);
  });

  it("generates when nothing is saved", () => {
    expect(shouldReuse(null, "h1", now)).toBe(false);
  });
});
