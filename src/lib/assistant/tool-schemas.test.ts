import { describe, expect, it } from "vitest";
import { READ_TOOLS, WRITE_TOOLS, isReadTool, isWriteTool, parseToolInput, toolDefinitions } from "./tool-schemas";

const ID = "8b5b2b8e-1d4f-4c3a-9e1a-2f0f8c5d7a11";

describe("tool input schemas", () => {
  it("keeps read and write tools apart, with no delete tools", () => {
    expect(READ_TOOLS).toEqual(["get_performance", "list_items", "get_item", "list_calendar", "get_brand_vision", "list_item_photos", "list_suggestions", "get_seo_audit", "list_press_releases", "get_agent_report"]);
    expect(WRITE_TOOLS).toEqual(["create_item", "update_item", "create_calendar_entry", "update_calendar_entry", "generate_item_plan"]);
    expect(READ_TOOLS.some(isWriteTool)).toBe(false);
    expect(WRITE_TOOLS.some(isReadTool)).toBe(false);
    expect([...READ_TOOLS, ...WRITE_TOOLS].some((n) => /delete|remove/.test(n))).toBe(false);
  });

  it("defaults the performance range and rejects unknown ranges", () => {
    expect(parseToolInput("get_performance", {})).toMatchObject({ ok: true, kind: "read", input: { range: "7d" } });
    expect(parseToolInput("get_performance", { range: "1y" }).ok).toBe(false);
  });

  it("rejects unknown tools and unknown fields", () => {
    expect(parseToolInput("delete_item", { id: ID })).toEqual({ ok: false, error: "Unknown tool: delete_item" });
    const r = parseToolInput("update_item", { id: ID, title: "New", created_by: "someone" });
    expect(r.ok).toBe(false);
  });

  it("validates calendar entries like the calendar dialog does", () => {
    const good = parseToolInput("create_calendar_entry", { title: "Wedge week email", channel: "Email", start_date: "2026-12-14" });
    expect(good).toMatchObject({ ok: true, kind: "write", input: { status: "Planned" } });
    expect(parseToolInput("create_calendar_entry", { title: "x", channel: "Fax", start_date: "2026-12-14" }).ok).toBe(false);
    expect(parseToolInput("create_calendar_entry", { title: "x", channel: "Email", start_date: "2027-02-29" }).ok).toBe(false);
    const backwards = parseToolInput("create_calendar_entry", { title: "x", channel: "Email", start_date: "2026-12-14", end_date: "2026-12-01" });
    expect(backwards.ok).toBe(false);
    if (!backwards.ok) expect(backwards.error).toMatch(/End date cannot be before/);
  });

  it("needs a real id and at least one field for updates", () => {
    expect(parseToolInput("update_item", { id: "not-an-id", title: "x" }).ok).toBe(false);
    expect(parseToolInput("update_item", { id: ID }).ok).toBe(false);
    expect(parseToolInput("update_item", { id: ID, shoot_date: null })).toMatchObject({ ok: true, input: { shoot_date: null } });
    expect(parseToolInput("update_calendar_entry", { id: ID, status: "Live" }).ok).toBe(true);
    expect(parseToolInput("update_item", { id: ID, status: "Archived" }).ok).toBe(false);
  });

  it("accepts brief fields on create and partial brief updates with null to clear", () => {
    expect(
      parseToolInput("create_item", {
        title: "Junior film",
        category: "Commercial",
        product_line: "Junior Sets",
        brief: { goal: "More fitting quizzes", audience: "Parents" },
      }),
    ).toMatchObject({ ok: true, input: { brief: { goal: "More fitting quizzes", audience: "Parents" } } });
    expect(parseToolInput("update_item", { id: ID, brief: { tone: null, talent: "Two juniors" } })).toMatchObject({
      ok: true,
      input: { brief: { tone: null, talent: "Two juniors" } },
    });
    expect(parseToolInput("update_item", { id: ID, brief: { budget_usd: 5 } }).ok).toBe(false);
    expect(parseToolInput("list_item_photos", { item_id: ID }).ok).toBe(true);
    expect(parseToolInput("list_item_photos", {}).ok).toBe(false);
  });

  it("only allows known plan sections", () => {
    expect(parseToolInput("generate_item_plan", { id: ID, sections: ["concept"] }).ok).toBe(true);
    expect(parseToolInput("generate_item_plan", { id: ID, sections: ["budget"] }).ok).toBe(false);
  });

  it("builds tool definitions from the same schemas", () => {
    const tools = toolDefinitions();
    expect(tools.map((t) => t.name)).toEqual([...READ_TOOLS, ...WRITE_TOOLS]);
    for (const t of tools) {
      expect(t.input_schema.type).toBe("object");
      expect(t.input_schema).not.toHaveProperty("$schema");
      expect(t.description?.length).toBeGreaterThan(20);
      expect(t.eager_input_streaming).toBe(true);
    }
    const entry = tools.find((t) => t.name === "create_calendar_entry")!;
    expect(entry.input_schema.required).toEqual(["title", "channel", "start_date"]);
    expect(tools.find((t) => t.name === "generate_item_plan")!.description).toMatch(/costs money/i);
    // Stable output: the prompt-cache prefix depends on it.
    expect(JSON.stringify(toolDefinitions())).toBe(JSON.stringify(tools));
  });
});
