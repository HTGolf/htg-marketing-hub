import { describe, expect, it } from "vitest";
import { canDecide, decideCall, settleCall } from "./approval";
import type { CallStatus } from "./types";

describe("approval state", () => {
  it("moves a pending call to approved or declined", () => {
    expect(decideCall("pending", "approve")).toEqual({ ok: true, next: "approved" });
    expect(decideCall("pending", "decline")).toEqual({ ok: true, next: "declined" });
  });

  it("refuses every second decision", () => {
    const done: CallStatus[] = ["approved", "declined", "failed", "skipped", "auto"];
    for (const status of done) {
      for (const action of ["approve", "decline"] as const) {
        const r = decideCall(status, action);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.status).toBe(409);
      }
    }
    const again = decideCall("approved", "approve");
    expect(again.ok === false && again.message).toBe("This change was already approved.");
    expect(decideCall(null, "approve")).toMatchObject({ ok: false, status: 404 });
  });

  it("settles an approved call by its outcome", () => {
    expect(settleCall(true)).toBe("approved");
    expect(settleCall(false)).toBe("failed");
  });

  it("lets only the conversation's owner decide", () => {
    const row = { user_id: "u1", conversation_id: "c1" };
    expect(canDecide(row, { id: "c1", user_id: "u1" }, "u1")).toBe(true);
    expect(canDecide(row, { id: "c1", user_id: "u1" }, "u2")).toBe(false);
    expect(canDecide(row, { id: "c2", user_id: "u1" }, "u1")).toBe(false);
    expect(canDecide({ user_id: "u2", conversation_id: "c1" }, { id: "c1", user_id: "u1" }, "u2")).toBe(false);
    expect(canDecide(null, { id: "c1", user_id: "u1" }, "u1")).toBe(false);
    expect(canDecide(row, null, "u1")).toBe(false);
  });
});
