/** Stored rows -> what the chat thread shows. Pure. */
import { formatShortDate } from "@/lib/format";
import { RANGE_LABEL } from "@/lib/metrics/range";
import type { RangeKey } from "@/lib/metrics/types";
import { isWriteTool } from "./tool-schemas";
import type { ChatItem, StoredRow } from "./types";

type TextBlock = { type: "text"; text: string };
type ResultBlock = { type: "tool_result"; content?: unknown; is_error?: boolean };

const isText = (b: unknown): b is TextBlock =>
  typeof b === "object" && b !== null && (b as { type?: unknown }).type === "text" && typeof (b as { text?: unknown }).text === "string";

export function textOf(content: unknown[] | null): string {
  return (content ?? [])
    .filter(isText)
    .map((b) => b.text)
    .join("\n\n")
    .trim();
}

function resultOf(row: StoredRow): { text: string | null; isError: boolean } {
  const block = (row.content ?? [])[0] as ResultBlock | undefined;
  if (!block) return { text: null, isError: false };
  const text = typeof block.content === "string" ? block.content : Array.isArray(block.content) ? textOf(block.content) : null;
  return { text, isError: Boolean(block.is_error) };
}

/** Short past-tense line for a read tool, e.g. "Checked performance · 7 days". */
export function activityLabel(name: string | null, input: Record<string, unknown> | null): string {
  const i = input ?? {};
  switch (name) {
    case "get_performance":
      return `Checked performance · ${RANGE_LABEL[(i.range as RangeKey) ?? "7d"] ?? "7 days"}`;
    case "list_items":
      return "Looked through items";
    case "get_item":
      return "Read an item's plan";
    case "list_calendar":
      return typeof i.from === "string" && typeof i.to === "string"
        ? `Checked the calendar · ${formatShortDate(i.from)} to ${formatShortDate(i.to)}`
        : "Checked the calendar";
    case "get_brand_vision":
      return "Read the brand vision";
    case "list_item_photos":
      return "Looked at an item's reference photos";
    case "list_suggestions":
      return "Read saved suggestions";
    case "get_seo_audit":
      return "Read the latest SEO audit";
    case "list_press_releases":
      return "Looked through press releases and backlinks";
    case "get_agent_report":
      return "Read an agent report";
    default:
      return name && isWriteTool(name) ? "Couldn't prepare that change" : "Looked something up";
  }
}

export function toChatItems(rows: StoredRow[]): ChatItem[] {
  const items: ChatItem[] = [];
  for (const row of rows) {
    if (row.role === "user") {
      const text = textOf(row.content);
      if (text) items.push({ kind: "user", id: row.id, text });
    } else if (row.role === "assistant") {
      const text = textOf(row.content);
      if (text) items.push({ kind: "assistant", id: row.id, text });
    } else if (row.status === "auto") {
      const { isError } = resultOf(row);
      items.push({ kind: "activity", id: row.id, label: activityLabel(row.tool_name, row.tool_input), failed: isError });
    } else if (row.summary && row.status) {
      const { text, isError } = resultOf(row);
      items.push({
        kind: "approval",
        id: row.id,
        toolName: row.tool_name ?? "",
        summary: row.summary,
        status: row.status,
        result: text,
        failed: isError || row.status === "failed",
      });
    }
  }
  return items;
}
