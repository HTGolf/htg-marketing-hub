/** robots.txt and sitemap.xml parsing. Pure. */
import { decodeEntities } from "./html";

interface Rule {
  allow: boolean;
  path: string;
}
interface Group {
  agents: string[];
  rules: Rule[];
}
export interface Robots {
  groups: Group[];
  sitemaps: string[];
}

export function parseRobots(text: string): Robots {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if ((key === "allow" || key === "disallow") && current) {
      // An empty Disallow means "allow everything" and adds no rule.
      if (value) current.rules.push({ allow: key === "allow", path: value });
    }
  }
  return { groups, sitemaps };
}

function ruleMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp(`^${body.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${anchored ? "$" : ""}`);
  return re.test(path);
}

/** The group that applies to an agent: the most specific named match, else "*", else none. */
function groupFor(robots: Robots, agent: string): Group | null {
  const a = agent.toLowerCase();
  let best: { g: Group; len: number } | null = null;
  for (const g of robots.groups) {
    for (const name of g.agents) {
      if (name !== "*" && a.includes(name) && (!best || name.length > best.len)) best = { g, len: name.length };
    }
  }
  if (best) return best.g;
  return robots.groups.find((g) => g.agents.includes("*")) ?? null;
}

/** Longest matching rule wins; Allow wins a tie. No matching rule means allowed. */
export function isAllowed(robots: Robots, agent: string, path: string): boolean {
  const g = groupFor(robots, agent);
  if (!g) return true;
  let best: Rule | null = null;
  for (const r of g.rules) {
    if (!ruleMatches(r.path, path)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

/** True when the agent may fetch neither the home page nor an ordinary page. */
export function blocksEverything(robots: Robots, agent: string): boolean {
  return !isAllowed(robots, agent, "/") && !isAllowed(robots, agent, "/products/example");
}

export const AI_CRAWLERS = [
  { agent: "GPTBot", owner: "OpenAI", purpose: "training data for ChatGPT models" },
  { agent: "OAI-SearchBot", owner: "OpenAI", purpose: "ChatGPT search results" },
  { agent: "ClaudeBot", owner: "Anthropic", purpose: "Claude's web data" },
  { agent: "PerplexityBot", owner: "Perplexity", purpose: "Perplexity search answers" },
  { agent: "Google-Extended", owner: "Google", purpose: "Gemini and AI training (not Google Search)" },
] as const;

export interface SitemapParse {
  kind: "index" | "urlset" | "unknown";
  locs: string[];
}

export function parseSitemap(xml: string): SitemapParse {
  const kind = /<sitemapindex\b/i.test(xml) ? "index" : /<urlset\b/i.test(xml) ? "urlset" : "unknown";
  const locs: string[] = [];
  for (const m of xml.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc\s*>/gi)) {
    const v = decodeEntities(m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "")).trim();
    if (v) locs.push(v);
  }
  return { kind, locs };
}
