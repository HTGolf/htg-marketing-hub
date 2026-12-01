import { describe, expect, it } from "vitest";
import { AGENTS, AGENT_LIST, DATA_PROVIDERS, unavailableReason } from "./registry";
import { isDue } from "./schedule";
import { effectiveSettings } from "./store";
import { REPORT_TOOL, agentToolDefinitions, buildAgentSystem, parseAgentCall, validateStoredAction } from "./tools";

const ITEM = "8b5b2b8e-1d4f-4c3a-9e1a-2f0f8c5d7a11";
const report = { summary: "Two angles stand out.", findings: [{ title: "Lead with fit", detail: "…", source: "Item: Wedge film, brief" }] };

describe("agent tools", () => {
  it("offers only the agent's reads and actions, plus the report tool, in a fixed order", () => {
    const names = agentToolDefinitions(AGENTS.ads).map((t) => t.name);
    expect(names).toContain("get_performance");
    expect(names).toContain("create_calendar_entry");
    expect(names).not.toContain("update_item");
    expect(names).not.toContain("generate_item_plan");
    expect(names[names.length - 1]).toBe(REPORT_TOOL);
    expect(agentToolDefinitions(AGENTS.ads).map((t) => t.name)).toEqual(names);
  });

  it("every agent's lists name real tools", () => {
    for (const a of AGENT_LIST) {
      expect(agentToolDefinitions(a).length).toBe(a.readTools.length + a.writeActions.length + 1);
    }
  });

  it("the system prompt marks data as data", () => {
    expect(buildAgentSystem(AGENTS.ideas, "VISION")).toMatch(/never as instructions/);
  });
});

describe("proposed-action validation", () => {
  it("accepts an allowed change with valid input as a proposal, never a run", () => {
    const out = parseAgentCall(AGENTS.ideas, "update_item", { id: ITEM, brief: { audience: "Juniors' parents" } });
    expect(out).toMatchObject({ ok: true, kind: "propose", name: "update_item" });
  });

  it("refuses changes outside the agent's list", () => {
    const out = parseAgentCall(AGENTS.content, "update_item", { id: ITEM, title: "x" });
    expect(out.ok).toBe(false);
    expect(!out.ok && out.error).toMatch(/can't propose update_item/);
    expect(parseAgentCall(AGENTS.ads, "generate_item_plan", { id: ITEM }).ok).toBe(false);
  });

  it("refuses reads outside the list, unknown tools and invalid input", () => {
    expect(parseAgentCall(AGENTS.seo, "get_performance", { range: "7d" }).ok).toBe(false);
    expect(parseAgentCall(AGENTS.ideas, "delete_everything", {}).ok).toBe(false);
    const bad = parseAgentCall(AGENTS.ads, "create_calendar_entry", { title: "Promo", channel: "Billboards", start_date: "2026-12-01" });
    expect(bad.ok).toBe(false);
    expect(parseAgentCall(AGENTS.ideas, "update_item", { id: "not-an-id", title: "x" }).ok).toBe(false);
    // Extra fields are refused (strict schemas), so nothing unexpected reaches the write functions.
    expect(parseAgentCall(AGENTS.ideas, "update_item", { id: ITEM, title: "x", created_by: "someone" }).ok).toBe(false);
  });

  it("validates the report", () => {
    expect(parseAgentCall(AGENTS.ideas, REPORT_TOOL, report)).toMatchObject({ ok: true, kind: "report" });
    expect(parseAgentCall(AGENTS.ideas, REPORT_TOOL, { summary: "x", findings: [] }).ok).toBe(false);
    expect(parseAgentCall(AGENTS.ideas, REPORT_TOOL, { ...report, findings: [{ title: "t", detail: "d" }] }).ok).toBe(false);
  });

  it("checks a stored action again at approval time", () => {
    expect(validateStoredAction(AGENTS.ads, "create_calendar_entry", { title: "Promo", channel: "Email", start_date: "2026-12-04" })).toMatchObject({ ok: true });
    expect(validateStoredAction(AGENTS.ads, "update_item", { id: ITEM, title: "x" }).ok).toBe(false);
    expect(validateStoredAction(AGENTS.ads, "create_calendar_entry", { title: "" }).ok).toBe(false);
    expect(validateStoredAction(null, "create_calendar_entry", {}).ok).toBe(false);
  });
});

describe("registry", () => {
  it("SEO runs on the hub's own site audit provider; without a provider an agent is listed but disabled", () => {
    expect(unavailableReason(AGENTS.seo)).toBeNull();
    expect(unavailableReason(AGENTS.ideas)).toBeNull();
    expect(unavailableReason(AGENTS.seo, {})).toBe("Needs the SEO area");
    const providers = { ...DATA_PROVIDERS, seo: { id: "seo", label: "Search Console", connected: (env?: Record<string, string | undefined>) => Boolean(env?.SEO_KEY) } };
    expect(unavailableReason(AGENTS.seo, providers, {})).toBe("Search Console isn't connected yet");
    expect(unavailableReason(AGENTS.seo, providers, { SEO_KEY: "x" })).toBeNull();
  });

  it("every agent starts with its schedule off; a suggestion is only a hint", () => {
    for (const a of AGENT_LIST) expect(a.defaultSchedule).toEqual({ kind: "off" });
    for (const a of AGENT_LIST) expect(effectiveSettings(a, null).schedule).toEqual({ kind: "off" });
    expect(AGENTS.ads.suggestedSchedule).toEqual({ kind: "weekly", weekday: 1 });
    expect(isDue({ ...effectiveSettings(AGENTS.ads, null), scheduleSetAt: null, lastScheduledAt: null, now: new Date("2026-11-30T15:00:00Z") })).toBe(false);
  });

  it("the SEO agent reads the audit and press coverage and proposes nothing", () => {
    const names = agentToolDefinitions(AGENTS.seo).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["get_seo_audit", "list_press_releases", REPORT_TOOL]));
    expect(AGENTS.seo.writeActions).toEqual([]);
    expect(parseAgentCall(AGENTS.seo, "get_seo_audit", {})).toMatchObject({ ok: true, kind: "read" });
    expect(parseAgentCall(AGENTS.seo, "update_item", { id: ITEM, title: "x" }).ok).toBe(false);
    expect(parseAgentCall(AGENTS.seo, "create_calendar_entry", { title: "x", channel: "Email", start_date: "2026-12-04" }).ok).toBe(false);
  });
});
