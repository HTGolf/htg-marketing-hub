/**
 * Keyword opportunities for a range, from the cached Search Console numbers (search-console-load.ts, an hour) and
 * the latest finished audit. Server only. No AI, and nothing here writes anywhere.
 */
import { readSeoConfig } from "./config";
import { GSC_DEFAULT_RANGE, GSC_RANGE_LABEL, gscToday, type GscRangeKey } from "./gsc-data";
import { buildOpportunities, type Opportunity } from "./opportunities";
import type { SearchConsoleResult } from "./search-console";
import { loadSearchConsole } from "./search-console-load";
import type { Issue } from "./types";

export type OpportunityState =
  /** Search Console isn't connected or failed: nothing to compute. */
  | "unavailable"
  /** Connected, but Google has no data yet (pre-launch). */
  | "no_data"
  /** Data, but no row passes the rules. */
  | "none"
  | "ok";

export interface OpportunityView {
  state: OpportunityState;
  opportunities: Opportunity[];
  rangeLabel: string;
}

/** The audited site's origin (what the Fix routes work on), or null when the audit isn't set up. */
export function auditOrigin(): string | null {
  const cfg = readSeoConfig();
  return cfg.ok ? cfg.origin : null;
}

export function opportunitiesFrom(result: SearchConsoleResult, issues: Issue[], origin: string | null): OpportunityView {
  if (result.status !== "ok") return { state: "unavailable", opportunities: [], rangeLabel: "" };
  const rangeLabel = `last ${GSC_RANGE_LABEL[result.data.range.key]}`;
  if (!result.data.hasData) return { state: "no_data", opportunities: [], rangeLabel };
  const opportunities = buildOpportunities({ ...result.data.detail, issues, origin });
  return { state: opportunities.length ? "ok" : "none", opportunities, rangeLabel };
}

/** For the downloads: the default range (28 days). */
export async function loadOpportunities(issues: Issue[], rangeKey: GscRangeKey = GSC_DEFAULT_RANGE): Promise<OpportunityView> {
  const result = await loadSearchConsole(rangeKey, gscToday());
  return opportunitiesFrom(result, issues, auditOrigin());
}
