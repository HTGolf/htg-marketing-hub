/** Compares two audit runs and exports issues as CSV. Pure. */
import { ruleFor } from "./rules";
import { CATEGORY_LABELS, type Issue, type Severity } from "./types";

export interface DiffEntry {
  code: string;
  title: string;
  severity: Severity;
  urls: string[];
}

export interface AuditDiff {
  fixed: DiffEntry[];
  added: DiffEntry[];
  open: DiffEntry[];
  counts: { fixed: number; added: number; open: number };
}

/**
 * Matches issues by check and address. "Fixed" means a check/address pair from the previous run is gone,
 * "new" means it wasn't there before, "still open" means it is in both. Grouped by check for display.
 */
export function diffAudits(previous: Issue[], current: Issue[]): AuditDiff {
  const pairs = (list: Issue[]) => {
    const m = new Map<string, { issue: Issue; urls: Set<string> }>();
    // "Expected until launch" findings (pre-launch runs) aren't problems to fix, so they are neither new nor fixed.
    for (const i of list) if (!i.expected) m.set(i.code, { issue: i, urls: new Set(i.items.map((x) => x.url)) });
    return m;
  };
  const before = pairs(previous);
  const after = pairs(current);
  const fixed: DiffEntry[] = [];
  const added: DiffEntry[] = [];
  const open: DiffEntry[] = [];
  const entry = (i: Issue, urls: string[]): DiffEntry => ({ code: i.code, title: i.title, severity: i.severity, urls });

  for (const [code, b] of before) {
    const a = after.get(code);
    const gone = [...b.urls].filter((u) => !a?.urls.has(u));
    if (gone.length) fixed.push(entry(b.issue, gone));
  }
  for (const [code, a] of after) {
    const b = before.get(code);
    const fresh = [...a.urls].filter((u) => !b?.urls.has(u));
    const kept = [...a.urls].filter((u) => b?.urls.has(u));
    if (fresh.length) added.push(entry(a.issue, fresh));
    if (kept.length) open.push(entry(a.issue, kept));
  }
  const n = (l: DiffEntry[]) => l.reduce((s, e) => s + e.urls.length, 0);
  return { fixed, added, open, counts: { fixed: n(fixed), added: n(added), open: n(open) } };
}

export function csvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  // Cells starting with these could run as formulas in spreadsheet apps.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Detail prefix for issues of a pre-launch run that the storefront password causes. */
export const EXPECTED_NOTE = "Expected until launch (the store is password protected; not scored).";

export function issuesToCsv(issues: Issue[]): string {
  const rows: (string | number)[][] = [["Severity", "Category", "Issue", "Address", "Detail", "Why it matters", "How to fix"]];
  for (const i of issues) {
    const rule = ruleFor(i.code);
    for (const item of i.items) {
      const note = i.expected ? `${EXPECTED_NOTE}${item.note ? ` ${item.note}` : ""}` : (item.note ?? "");
      rows.push([i.severity, CATEGORY_LABELS[i.category], i.title, item.url, note, rule?.why ?? "", rule?.fix ?? ""]);
    }
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
