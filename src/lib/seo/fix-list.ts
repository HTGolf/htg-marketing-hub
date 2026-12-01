/**
 * The fix list: the latest audit as a checklist, one row per problem and page, most important first, each with how
 * to fix it. Also the spreadsheet (CSV) form and the tick-off comparison with the next audit. Pure, so it is unit
 * tested.
 */
import { csvCell, EXPECTED_NOTE } from "./diff";
import { FIELD_LABELS, FIXABLE_CODES, canFixField, resourceForUrl, type FixField, type ResourceRef } from "./fix-targets";
import { OPPORTUNITY_LABELS, type Opportunity } from "./opportunities";
import { ruleFor } from "./rules";
import { CATEGORY_LABELS, type Category, type Issue, type Severity } from "./types";

export interface FixRow {
  /** `${code}|${url}`: what a tick is saved against. */
  key: string;
  code: string;
  severity: Severity;
  category: Category;
  problem: string;
  url: string;
  /** The address without the site origin ("/" for the home page). */
  path: string;
  note: string | null;
  why: string;
  howToFix: string;
  /** Pre-launch only: caused by the storefront password. Listed separately; no action needed. */
  expected: boolean;
  /** 1, 2, 3… for rows that need action, in order; null for expected rows. */
  priority: number | null;
  /** Set when the hub can change this in Shopify (subject to the app's scopes). */
  fix: { field: FixField; resource: ResourceRef } | null;
}

export const rowKey = (code: string, url: string) => `${code}|${url}`;

export function shortPath(url: string, origin: string): string {
  return url.startsWith(origin) ? url.slice(origin.length) || "/" : url;
}

const EXPECTED_FIX =
  "No action needed: the storefront password causes this on purpose. It goes away at launch; run the audit again after launch to confirm.";

/**
 * Issues (already sorted by buildIssues: expected last, then severity, then points) become rows in that order.
 * Within an issue, pages keep the audit's order.
 */
export function buildFixList(issues: Issue[], origin: string): FixRow[] {
  const rows: FixRow[] = [];
  let n = 0;
  const ordered = [...issues.filter((i) => !i.expected), ...issues.filter((i) => i.expected)];
  for (const issue of ordered) {
    const rule = ruleFor(issue.code);
    const field = FIXABLE_CODES[issue.code];
    const expected = Boolean(issue.expected);
    for (const item of issue.items) {
      const resource = field && !expected ? resourceForUrl(item.url, origin) : null;
      const fix = resource && field && canFixField(resource.type, field) ? { field, resource } : null;
      rows.push({
        key: rowKey(issue.code, item.url),
        code: issue.code,
        severity: issue.severity,
        category: issue.category,
        problem: issue.title,
        url: item.url,
        path: shortPath(item.url, origin),
        note: item.note ?? null,
        why: rule?.why ?? "",
        howToFix: expected ? EXPECTED_FIX : (rule?.fix ?? ""),
        expected,
        priority: expected ? null : ++n,
        fix,
      });
    }
  }
  return rows;
}

/** Issues whose affected list was cut (more pages than the audit keeps per issue). */
export function cappedCodes(issues: Issue[]): Set<string> {
  return new Set(issues.filter((i) => i.count > i.items.length).map((i) => i.code));
}

// ---------------------------------------------------------------- ticks

export interface Tick {
  issue_code: string;
  page_url: string;
  ticked_at: string;
  ticked_by_name: string | null;
}

/**
 * pending        ticked after the latest audit ran: the next audit will tell
 * still_present  ticked before the latest audit, and that audit still found it
 * fixed          ticked before the latest audit, and that audit no longer found it (confirmed fixed)
 * unconfirmed    ticked before, not listed, but the audit cut that issue's list short, so it can't say
 */
export type TickStatus = "pending" | "still_present" | "fixed" | "unconfirmed";

export interface TickState {
  tick: Tick;
  key: string;
  status: TickStatus;
}

export function tickStates(ticks: Tick[], rows: FixRow[], auditStartedAt: string, capped: Set<string> = new Set()): TickState[] {
  const open = new Set(rows.filter((r) => !r.expected).map((r) => r.key));
  const auditAt = Date.parse(auditStartedAt);
  return ticks.map((tick) => {
    const key = rowKey(tick.issue_code, tick.page_url);
    const before = Date.parse(tick.ticked_at) < auditAt;
    let status: TickStatus;
    if (!before) status = "pending";
    else if (open.has(key)) status = "still_present";
    else if (capped.has(tick.issue_code)) status = "unconfirmed";
    else status = "fixed";
    return { tick, key, status };
  });
}

export const TICK_LABELS: Record<TickStatus, string> = {
  pending: "Ticked, the next audit will check it",
  still_present: "Ticked, but the latest audit still found it",
  fixed: "Confirmed fixed by the latest audit",
  unconfirmed: "Ticked; the audit listed only some pages for this check, so it can't confirm",
};

// ---------------------------------------------------------------- spreadsheet

/** One line of numbers for an opportunity, as the spreadsheet and the printable page show it. */
export function opportunityNumbers(o: Opportunity, rangeLabel: string): string {
  const ctr = `${(o.ctr * 100).toFixed(o.ctr < 0.1 ? 1 : 0)}%`;
  return `Google Search Console, ${rangeLabel}: ${Math.round(o.clicks)} clicks, ${Math.round(o.impressions)} impressions, CTR ${ctr}, average position ${o.position.toFixed(1)}`;
}

/** The opportunity's heading: the kind, then the query or the page. */
export function opportunityTitle(o: Opportunity): string {
  return `${OPPORTUNITY_LABELS[o.kind]}: ${o.query ? `"${o.query}"` : (o.path ?? "")}`;
}

/**
 * `opportunities` (keyword opportunities from Search Console) follow the audit rows, marked "Keyword" in the
 * Priority column, with why each is listed and what would help.
 */
export function fixListCsv(rows: FixRow[], ticks: TickState[] = [], opportunities: Opportunity[] = [], rangeLabel = "last 28 days"): string {
  const byKey = new Map(ticks.map((t) => [t.key, t]));
  const out: (string | number)[][] = [
    ["Priority", "Done", "Severity", "Category", "Problem", "Page", "Address", "Detail", "How to fix", "Fix in the hub", "Why it matters"],
  ];
  for (const r of rows) {
    const t = byKey.get(r.key);
    const done = t ? (t.status === "still_present" ? "Ticked (still found)" : "Ticked") : "";
    out.push([
      r.expected ? "Expected until launch" : (r.priority ?? ""),
      r.expected ? "No action needed" : done,
      r.severity,
      CATEGORY_LABELS[r.category],
      r.problem,
      r.path,
      r.url,
      r.expected ? `${EXPECTED_NOTE}${r.note ? ` ${r.note}` : ""}` : (r.note ?? ""),
      r.howToFix,
      r.fix ? `Yes: ${FIELD_LABELS[r.fix.field]}` : "No",
      r.why,
    ]);
  }
  for (const o of opportunities) {
    out.push([
      "Keyword",
      "",
      "opportunity",
      "Search (Google)",
      opportunityTitle(o),
      o.path ?? "",
      o.pageUrl ?? o.page ?? "",
      o.why,
      o.help,
      o.fixes.length ? `Yes: ${o.fixes.map((f) => FIELD_LABELS[f.field]).join(", ")}` : "No",
      opportunityNumbers(o, rangeLabel),
    ]);
  }
  // Ticked and confirmed gone: listed at the end so the sheet is a full record.
  for (const t of ticks.filter((x) => x.status === "fixed")) {
    out.push(["Fixed", "Confirmed fixed", "", "", ruleFor(t.tick.issue_code)?.title ?? t.tick.issue_code, "", t.tick.page_url, "Gone in the latest audit", "", "", ""]);
  }
  return out.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
