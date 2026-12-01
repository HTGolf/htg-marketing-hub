import { formatBriefForPrompt, type Brief } from "@/lib/brief";

export interface ItemContextInput {
  title: string;
  category: string;
  product_line: string;
  idea: string;
  shoot_date: string | null;
  shoot_location: string | null;
  deliverables: string | null;
  brief?: Brief | null;
}

/** The item as plain lines, shared by the cheap helper prompts (intake, search ideas, image prompt). */
export function formatItemContext(item: ItemContextInput, photoNotes: { tag: string; caption: string }[] = []): string {
  const lines = [
    "ITEM",
    `Title: ${item.title}`,
    `Category: ${item.category}`,
    `Product line: ${item.product_line}`,
    `Idea: ${item.idea?.trim() || "(none given)"}`,
    `Shoot date: ${item.shoot_date ?? "(not set)"}`,
    `Shoot location: ${item.shoot_location ?? "(not set)"}`,
    `Deliverables: ${item.deliverables ?? "(not set)"}`,
    "",
    formatBriefForPrompt(item.brief),
  ];
  const notes = photoNotes.filter((p) => p.caption.trim() || p.tag);
  if (notes.length) {
    lines.push("", "REFERENCE PHOTOS THE TEAM ADDED (captions only)");
    for (const p of notes) lines.push(`- [${p.tag}] ${p.caption.trim() || "(no caption)"}`);
  }
  return lines.join("\n");
}
