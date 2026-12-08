import { describe, expect, it } from "vitest";
import { NO_SCHEDULER, cadence, hubUrl } from "./scheduler";

const now = new Date("2026-12-07T20:00:00Z");
const on = { ...NO_SCHEDULER, migrated: true, enabled: true, everyMinutes: 1, enabledAt: "2026-12-01T00:00:00Z" };

describe("cadence", () => {
  it("promises about a minute while the Supabase job keeps checking in", () => {
    expect(cadence({ ...on, lastCheckAt: "2026-12-07T19:59:10Z" }, null, now)).toEqual({ everyMinutes: 1, stale: false, source: "supabase" });
  });
  it("falls back to the daily check, and says so, when the job stopped checking in", () => {
    expect(cadence({ ...on, lastCheckAt: "2026-12-07T19:00:00Z" }, null, now)).toEqual({ everyMinutes: null, stale: true, source: "daily" });
  });
  it("trusts a job that was only just turned on", () => {
    expect(cadence({ ...on, enabledAt: "2026-12-07T19:58:00Z", lastCheckAt: null }, null, now).source).toBe("supabase");
  });
  it("uses INSTAGRAM_CHECK_EVERY_MINUTES, else the daily cron, when the job is off", () => {
    expect(cadence(NO_SCHEDULER, 5, now)).toEqual({ everyMinutes: 5, stale: false, source: "env" });
    expect(cadence(NO_SCHEDULER, null, now)).toEqual({ everyMinutes: null, stale: false, source: "daily" });
  });
});

describe("hubUrl", () => {
  it("prefers Vercel's production domain", () => {
    expect(hubUrl({ VERCEL_PROJECT_PRODUCTION_URL: "hub.harrytaylorgolf.com" }, "https://preview-x.vercel.app")).toBe("https://hub.harrytaylorgolf.com");
  });
  it("uses the page's https origin otherwise, never a local one", () => {
    expect(hubUrl({}, "https://hub.example.com")).toBe("https://hub.example.com");
    expect(hubUrl({}, "http://127.0.0.1:3000")).toBeNull();
    expect(hubUrl({}, "https://localhost:3000")).toBeNull();
    expect(hubUrl({ VERCEL_PROJECT_PRODUCTION_URL: "bad/host" }, null)).toBeNull();
  });
});
