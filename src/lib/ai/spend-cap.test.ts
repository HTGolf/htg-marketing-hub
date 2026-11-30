import { describe, expect, it } from "vitest";
import { evaluateSpendCap, monthStartIso } from "./spend-cap";

describe("evaluateSpendCap", () => {
  it("allows spend below the cap", () => {
    const r = evaluateSpendCap(50, 200);
    expect(r.allowed).toBe(true);
    expect(r.remainingUsd).toBe(150);
  });

  it("refuses when spend equals the cap", () => {
    const r = evaluateSpendCap(200, 200);
    expect(r.allowed).toBe(false);
    expect(r.message).toMatch(/cap reached/i);
  });

  it("refuses when spend exceeds the cap", () => {
    const r = evaluateSpendCap(250.5, 200);
    expect(r.allowed).toBe(false);
    expect(r.remainingUsd).toBe(0);
  });

  it("refuses everything when the cap is zero", () => {
    expect(evaluateSpendCap(0, 0).allowed).toBe(false);
  });
});

describe("monthStartIso", () => {
  it("returns the first of the month in UTC", () => {
    expect(monthStartIso(new Date("2026-11-30T23:59:00Z"))).toBe("2026-11-01T00:00:00.000Z");
  });
});
