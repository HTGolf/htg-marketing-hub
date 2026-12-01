import { describe, expect, it } from "vitest";
import { LEASE_MS, RUN_STATUSES, canClaim, isTerminal, transition } from "./state";

describe("run state machine", () => {
  it("runs queued -> running -> waiting -> running -> done", () => {
    let s = transition("queued", "claim");
    expect(s).toBe("running");
    s = transition(s!, "step");
    expect(s).toBe("running");
    s = transition(s!, "pause");
    expect(s).toBe("waiting");
    s = transition(s!, "claim");
    expect(s).toBe("running");
    expect(transition(s!, "finish")).toBe("done");
  });

  it("only a queued scheduled run can be skipped", () => {
    expect(transition("queued", "skip")).toBe("skipped");
    expect(transition("running", "skip")).toBeNull();
  });

  it("budget and failure end a run from any open state", () => {
    for (const s of ["queued", "running", "waiting"] as const) {
      expect(transition(s, "budget")).toBe("budget_reached");
      expect(transition(s, "fail")).toBe("failed");
    }
  });

  it("finished runs never change again", () => {
    for (const s of RUN_STATUSES.filter(isTerminal)) {
      for (const e of ["claim", "step", "pause", "finish", "fail", "budget", "skip"] as const) expect(transition(s, e)).toBeNull();
    }
  });

  it("resume: a waiting run or a running run whose lease expired can be claimed; a held lease is busy", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(canClaim({ status: "waiting", lease_until: null }, now)).toEqual({ ok: true });
    expect(canClaim({ status: "queued", lease_until: null }, now)).toEqual({ ok: true });
    expect(canClaim({ status: "running", lease_until: new Date(now + 1000).toISOString() }, now)).toEqual({ ok: false, reason: "busy" });
    expect(canClaim({ status: "running", lease_until: new Date(now - LEASE_MS).toISOString() }, now)).toEqual({ ok: true });
    expect(canClaim({ status: "done", lease_until: null }, now)).toEqual({ ok: false, reason: "finished" });
  });
});
