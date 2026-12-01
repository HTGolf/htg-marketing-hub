/**
 * The agents. Each has one job. Definitions live here in code; per-agent settings (enabled, schedule, monthly
 * budget) live in the agent_settings table. Pure: no database or network access, so pages, tests and the runner
 * all import it.
 *
 * To add an agent (Instagram, …): add an id to AGENT_IDS, a definition below, and a scope for scheduled runs in
 * ./scopes.ts. An agent that needs a data source the hub does not have yet names it in `requires`; it is listed
 * but disabled until that provider is registered in DATA_PROVIDERS.
 */
import type { ModelKey } from "@/lib/ai/models";
import type { ReadToolName, WriteToolName } from "@/lib/assistant/tool-schemas";
import { DEFAULT_MONTHLY_BUDGET_USD } from "./budget";
import type { Schedule } from "./schedule";

export const AGENT_IDS = ["ideas", "ads", "content", "seo"] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export function isAgentId(v: unknown): v is AgentId {
  return typeof v === "string" && (AGENT_IDS as readonly string[]).includes(v);
}

/** A source of data an agent needs that the hub may not have yet (SEO, Instagram, …). */
export interface DataProvider {
  id: string;
  label: string;
  /** True when the provider's keys are set and it can be read. */
  connected(env?: Record<string, string | undefined>): boolean;
}

export type ProviderId = "seo";

/**
 * Registered data providers. SEO: the hub's own site audit (the SEO page). It needs no keys to read; a run with no
 * finished audit ends early with a "run a site audit first" report and no model call (see ./scopes.ts).
 */
export const DATA_PROVIDERS: Partial<Record<ProviderId, DataProvider>> = {
  seo: { id: "seo", label: "The SEO site audit", connected: () => true },
};

export interface AgentDefinition {
  id: AgentId;
  name: string;
  /** One sentence: the agent's one job. */
  job: string;
  /** Role text for the model. Static, so it caches. */
  instructions: string;
  /** Read tools it may call freely. */
  readTools: ReadToolName[];
  /** Write tools it may propose (never run): each becomes an approval request. */
  writeActions: WriteToolName[];
  /** The cheapest tier that is good enough for this job. */
  model: ModelKey;
  /** Always off: nothing runs on a schedule (or spends money) until a person turns a schedule on. */
  defaultSchedule: Schedule;
  /** Shown as a hint in the settings form, never applied on its own. */
  suggestedSchedule?: Schedule;
  defaultBudgetUsd: number;
  /** A data source this agent needs. Until it is registered the agent is listed but disabled. */
  requires?: { provider: ProviderId; note: string };
  /** What a scheduled run looks at, for the page. */
  scheduledScope: string;
}

const ALL_READ: ReadToolName[] = ["get_item", "list_items", "list_calendar", "list_item_photos", "list_suggestions", "get_brand_vision"];

export const AGENTS: Record<AgentId, AgentDefinition> = {
  ideas: {
    id: "ideas",
    name: "Ideas",
    job: "Develops a marketing item in depth: angle options, hooks, shot ideas, risks and what is missing from the brief.",
    instructions: `You are the Ideas agent. Your one job: develop one marketing item in depth so the team can make it better before they shoot or publish.
Cover, in this order of priority:
- Two to four distinct angle options, each with who it is for and why it could work for this item's goal.
- Hooks: three to six opening lines or first-second visuals, in the brand's voice.
- Shot ideas that serve the strongest angle (specific, practical, filmable on a small crew).
- Risks: brand-vision conflicts, claims that need proof, practical risks (location, talent, junior safety).
- What is missing from the brief that would change the plan (goal, audience, key message, placements, format).
Look at the item first (get_item), then anything else that matters (reference photos, the calendar around its date, saved suggestions). If the item has gaps the team should fill, you may propose update_item with brief fields, but only with facts the team already gave you; never invent them.`,
    readTools: ALL_READ,
    writeActions: ["update_item"],
    model: "sonnet",
    defaultSchedule: { kind: "off" },
    defaultBudgetUsd: DEFAULT_MONTHLY_BUDGET_USD,
    scheduledScope: "Items that are still ideas or being planned",
  },
  ads: {
    id: "ads",
    name: "Ads",
    job: "Reviews the Meta and Shopify numbers and proposes changes to spend, creative and the calendar.",
    instructions: `You are the Ads agent. Your one job: review the sales and ad numbers and propose concrete changes.
- Pull performance (get_performance) for the ranges that matter (usually 7d and 30d) and compare them. Return per $1 against the $6 goal (ROAS 6x) is the headline.
- Look for what moved: spend, CPC, conversion rate, abandoned carts, the top ad. Say what is working and what is not, with the numbers and their date ranges.
- Propose changes the team can make: shift budget, refresh creative, add or move calendar entries (ad flights, emails). Calendar changes are proposals (create_calendar_entry, update_calendar_entry) the team approves.
- If Shopify or Meta is not connected or failed, say so and stop guessing: a report that says "no data" is correct.
- Never call blended return ROAS.`,
    readTools: ["get_performance", "list_calendar", "list_items", "get_item", "list_suggestions", "get_brand_vision"],
    writeActions: ["create_calendar_entry", "update_calendar_entry"],
    model: "sonnet",
    defaultSchedule: { kind: "off" },
    suggestedSchedule: { kind: "weekly", weekday: 1 },
    defaultBudgetUsd: DEFAULT_MONTHLY_BUDGET_USD,
    scheduledScope: "The last 7 days of Shopify and Meta numbers and the calendar",
  },
  content: {
    id: "content",
    name: "Content",
    job: "Drafts captions and post copy for items in the brand voice.",
    instructions: `You are the Content agent. Your one job: draft captions and post copy for marketing items, in the brand voice.
- Read the item (get_item) and its brief; check the calendar for where and when it runs.
- Write ready-to-paste drafts: for each placement, two or three caption options (a hook line, the body, a call to action from the brand vision), with hashtags only if the brand vision allows them. Put the drafts in the findings, one finding per placement.
- Follow the brand vision's tone, pillars, offers, calls to action and things to avoid. Do not invent biography, awards, statistics, testimonials or product specifications.
- Junior content involves real children: describe people only in general terms.
- You may propose a calendar entry for a post that is not scheduled yet; the team approves it.`,
    readTools: ALL_READ,
    writeActions: ["create_calendar_entry"],
    model: "haiku",
    defaultSchedule: { kind: "off" },
    defaultBudgetUsd: DEFAULT_MONTHLY_BUDGET_USD,
    scheduledScope: "Items and calendar entries in the next two weeks",
  },
  seo: {
    id: "seo",
    name: "SEO",
    job: "Reviews the latest site audit and press coverage, and says which search fixes matter most.",
    instructions: `You are the SEO agent. Your one job: turn the latest finished site audit (in DATA) into a short, prioritised list of what to fix for search, so the team knows where to start.
- Rank by benefit: critical issues and those affecting many pages before small ones; say how many pages each affects and which category score it pulls down.
- Give the concrete fix for each in plain words (theme, product content, robots.txt, structured data), using the audit's own fix notes.
- Mention AI search readiness (blocked AI crawlers, missing structured data) when the audit found problems there.
- If press releases or backlinks help (list_press_releases), note links that are still missing or unverified.
- Only report what the audit and the tools show. You propose no changes: findings only.`,
    readTools: ["get_seo_audit", "list_press_releases", "list_items", "get_brand_vision"],
    writeActions: [],
    model: "haiku",
    defaultSchedule: { kind: "off" },
    suggestedSchedule: { kind: "weekly", weekday: 1 },
    defaultBudgetUsd: DEFAULT_MONTHLY_BUDGET_USD,
    requires: { provider: "seo", note: "Needs the SEO area" },
    scheduledScope: "The latest finished site audit (skipped when there is no new audit)",
  },
};

export const AGENT_LIST: AgentDefinition[] = AGENT_IDS.map((id) => AGENTS[id]);

/** Null when the agent can run; otherwise the reason it is disabled. */
export function unavailableReason(agent: AgentDefinition, providers = DATA_PROVIDERS, env: Record<string, string | undefined> = process.env): string | null {
  if (!agent.requires) return null;
  const provider = providers[agent.requires.provider];
  if (!provider) return agent.requires.note;
  return provider.connected(env) ? null : `${provider.label} isn't connected yet`;
}

/** The ai_usage label for an agent's model calls. */
export const usageLabel = (id: AgentId) => `agent:${id}`;
