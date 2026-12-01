/**
 * Turns a proposed write into the plain-language card the user approves: field by field, and for updates
 * the old value next to the new one. Pure, so it is unit tested and the card always matches the stored call.
 */
import { BRIEF_KEYS, BRIEF_LABELS } from "@/lib/brief";
import { formatDate } from "@/lib/format";
import type { ChangeLine, ChangeSummary } from "./types";
import type { WriteToolName } from "./tool-schemas";

const SECTION_LABEL: Record<string, string> = { concept: "Concept", locations: "Locations", shot_list: "Shot list" };

const FIELD_LABEL: Record<string, string> = {
  title: "Title",
  category: "Category",
  product_line: "Product line",
  idea: "Idea",
  status: "Status",
  shoot_date: "Shoot date",
  shoot_location: "Shoot location",
  deliverables: "Deliverables",
  channel: "Channel",
  start_date: "Start date",
  end_date: "End date",
  notes: "Notes",
  item_id: "Linked item",
};

const DATE_FIELDS = new Set(["shoot_date", "start_date", "end_date"]);

export interface SummaryContext {
  /** The record being updated, as it is now (for updates and plan generation). */
  current?: Record<string, unknown> | null;
  /** Titles of items referenced by id, so the card can name them. */
  itemTitles?: Record<string, string>;
}

function display(field: string, value: unknown, ctx: SummaryContext): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (field === "item_id") return ctx.itemTitles?.[String(value)] ?? "An item";
  if (DATE_FIELDS.has(field)) return formatDate(String(value));
  return String(value);
}

const same = (a: unknown, b: unknown) => (a ?? "") === (b ?? "") || String(a ?? "") === String(b ?? "");

/** Brief fields appear on the card as "Brief: Goal" and so on, one line each. */
function flattenBrief(record: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(record ?? {}) };
  const brief = record?.brief as Record<string, unknown> | null | undefined;
  delete out.brief;
  if (brief && typeof brief === "object") for (const k of BRIEF_KEYS) if (k in brief) out[`brief.${k}`] = brief[k];
  return out;
}
for (const k of BRIEF_KEYS) FIELD_LABEL[`brief.${k}`] = `Brief: ${BRIEF_LABELS[k]}`;
const BRIEF_ORDER = BRIEF_KEYS.map((k) => `brief.${k}`);

function createLines(input: Record<string, unknown>, order: string[], ctx: SummaryContext): ChangeLine[] {
  return order
    .filter((f) => display(f, input[f], ctx) !== null)
    .map((f) => ({ label: FIELD_LABEL[f] ?? f, to: display(f, input[f], ctx) }));
}

function updateLines(input: Record<string, unknown>, order: string[], ctx: SummaryContext): ChangeLine[] {
  const current = ctx.current ?? {};
  return order
    .filter((f) => f in input && input[f] !== undefined && !same(input[f], current[f]))
    .map((f) => ({ label: FIELD_LABEL[f] ?? f, from: display(f, current[f], ctx), to: display(f, input[f], ctx) }));
}

const ITEM_FIELDS = ["title", "category", "product_line", "status", "idea", "shoot_date", "shoot_location", "deliverables"];
const ENTRY_FIELDS = ["title", "channel", "start_date", "end_date", "status", "notes", "item_id"];

export function buildChangeSummary(name: WriteToolName, input: Record<string, unknown>, ctx: SummaryContext = {}): ChangeSummary {
  const currentTitle = typeof ctx.current?.title === "string" ? ctx.current.title : undefined;
  switch (name) {
    case "create_item":
      return {
        title: "Create an item",
        target: String(input.title ?? ""),
        lines: createLines(flattenBrief(input), [...ITEM_FIELDS, ...BRIEF_ORDER], ctx),
      };
    case "create_calendar_entry":
      return {
        title: "Add to the calendar",
        target: String(input.title ?? ""),
        lines: createLines({ status: "Planned", ...input }, ENTRY_FIELDS, ctx),
      };
    case "update_item":
    case "update_calendar_entry": {
      const lines =
        name === "update_item"
          ? updateLines(flattenBrief(input), [...ITEM_FIELDS, ...BRIEF_ORDER], { ...ctx, current: flattenBrief(ctx.current) })
          : updateLines(input, ENTRY_FIELDS, ctx);
      return {
        title: name === "update_item" ? "Update item" : "Update calendar entry",
        target: currentTitle,
        lines,
        warning: lines.length === 0 ? "Nothing would change: these values are already set." : undefined,
      };
    }
    case "generate_item_plan": {
      const sections = (Array.isArray(input.sections) && input.sections.length ? input.sections : Object.keys(SECTION_LABEL)) as string[];
      const replaced = sections.filter((s) => ctx.current?.[s] != null).map((s) => SECTION_LABEL[s] ?? s);
      const lines: ChangeLine[] = [{ label: "Sections", to: sections.map((s) => SECTION_LABEL[s] ?? s).join(", ") }];
      if (typeof input.instruction === "string" && input.instruction.trim()) lines.push({ label: "Direction", to: input.instruction.trim() });
      const cost = "Runs the Creative Director and the brand check, which costs money and counts toward the monthly AI spend cap.";
      return {
        title: "Generate the plan",
        target: currentTitle,
        lines,
        warning: replaced.length ? `${cost} Replaces the current ${replaced.join(", ")}.` : cost,
      };
    }
  }
}
