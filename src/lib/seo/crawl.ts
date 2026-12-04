/**
 * The audit crawler, as resumable steps. Each step does as much as fits in its time budget and returns the
 * updated state; the browser keeps calling the step route until the state reaches "finalize". No AI.
 *
 * Phases: site (robots.txt, sitemaps, https and www probes, llms.txt) -> pages (up to maxPages, sitemap first
 * then internal links, 3 at a time) -> links (status of linked and sitemap addresses that were not crawled)
 * -> finalize (issues and score, done by the caller).
 */
import { analyzePage } from "./checks";
import type { SeoConfig } from "./config";
import { buildIssues, scoreAudit } from "./issues";
import { AI_CRAWLERS, blocksEverything, isAllowed, parseRobots, parseSitemap, type Robots } from "./robots";
import { checkStorefrontAccess } from "./storefront";
import type { AuditSummary, CrawlState, Issue, PageResult, SiteResult } from "./types";
import {
  REQUEST_TIMEOUT_MS,
  USER_AGENT,
  checkResolvesPublic,
  checkUrlShape,
  isLoopbackHost,
  safeFetch,
  type CookieJar,
  type Lookup,
  type SafeFetchOptions,
} from "./url-safety";

export const CONCURRENCY = 3;
export const STEP_BUDGET_MS = 30_000;
export const LINK_CHECK_CAP = 100;
export const SITEMAP_URL_CAP = 500;
export const SITEMAP_CHILD_CAP = 5;
const SOURCES_PER_LINK = 5;

type Cfg = Extract<SeoConfig, { ok: true }>;

export interface StepDeps {
  fetchImpl?: typeof fetch;
  lookup?: Lookup;
  now?: () => number;
  budgetMs?: number;
  timeoutMs?: number;
  /** Overrides SEO_STOREFRONT_PASSWORD (tests). `null` means not set. */
  password?: string | null;
  /**
   * False for other people's sites (competitor grading): never look for a storefront password page and never
   * post our password anywhere. Default true (our own store).
   */
  storefront?: boolean;
}

/** StepDeps plus this step's storefront cookies (in memory only, gone when the step ends). */
type RunDeps = StepDeps & { jar?: CookieJar };

export function initialState(): CrawlState {
  return {
    phase: "site",
    queue: [],
    seen: [],
    pages: [],
    linkSources: {},
    linkQueue: [],
    linkResults: {},
    sitemapUrls: [],
    robotsTxt: null,
    site: null,
  };
}

function fetchOpts(cfg: Cfg, deps: RunDeps, extra: Partial<SafeFetchOptions> = {}): SafeFetchOptions {
  return {
    allowLocal: cfg.allowLocal,
    sameOrigin: cfg.origin,
    fetchImpl: deps.fetchImpl,
    lookup: deps.lookup,
    timeoutMs: deps.timeoutMs ?? REQUEST_TIMEOUT_MS,
    cookies: deps.jar,
    ...extra,
  };
}

/**
 * One request, no redirects followed, no body read. Used for the http->https and www probes, which by design
 * ask for a different scheme or host than the audited origin. The host is always the configured one (or its
 * www twin) and must pass the same public-host checks.
 */
async function probeOnce(url: string, cfg: Cfg, deps: StepDeps): Promise<{ status: number; location: string | null } | null> {
  const asHttps = new URL(url);
  if (!(cfg.allowLocal && isLoopbackHost(asHttps.hostname))) asHttps.protocol = "https:";
  const shape = checkUrlShape(asHttps.href, { allowLocal: cfg.allowLocal });
  if (!shape.ok) return null;
  if (await checkResolvesPublic(shape.url, { allowLocal: cfg.allowLocal, lookup: deps.lookup })) return null;
  try {
    const res = await (deps.fetchImpl ?? fetch)(url, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(deps.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
    await res.body?.cancel().catch(() => {});
    return { status: res.status, location: res.headers.get("location") };
  } catch {
    return null;
  }
}

function robotsFrom(state: CrawlState): Robots {
  return parseRobots(state.robotsTxt ?? "");
}

function crawlable(state: CrawlState, url: string): boolean {
  if (state.ignoreRobots) return true;
  return isAllowed(robotsFrom(state), USER_AGENT, new URL(url).pathname);
}

async function sitePhase(state: CrawlState, cfg: Cfg, deps: RunDeps): Promise<void> {
  const origin = cfg.origin;
  const robotsRes = await safeFetch(`${origin}/robots.txt`, fetchOpts(cfg, deps, { accept: ["text/plain"] }));
  const robotsPresent = robotsRes.ok && robotsRes.status === 200 && robotsRes.body !== null;
  state.robotsTxt = robotsPresent ? robotsRes.body!.slice(0, 100_000) : null;
  const robots = robotsFrom(state);
  // Behind the storefront password Shopify's robots.txt blocks everything. Signed in, crawl the real pages anyway
  // (the finding is reported as expected until launch); a live store's robots.txt is always obeyed.
  state.ignoreRobots = Boolean(state.prelaunch) && robotsPresent && blocksEverything(robots, USER_AGENT);

  // Sitemaps: whatever robots.txt lists on this origin, else /sitemap.xml. Indexes are followed one level.
  const listed = robots.sitemaps.filter((s) => {
    try {
      return new URL(s).origin === origin;
    } catch {
      return false;
    }
  });
  const sitemapUrl = listed[0] ?? `${origin}/sitemap.xml`;
  const xmlTypes = ["application/xml", "text/xml", "application/rss+xml", "text/plain"];
  const smRes = await safeFetch(sitemapUrl, fetchOpts(cfg, deps, { accept: xmlTypes }));
  const urls = new Set<string>();
  let isIndex = false;
  let children = 0;
  let present = false;
  const addLocs = (locs: string[]) => {
    for (const loc of locs) {
      if (urls.size >= SITEMAP_URL_CAP) return;
      try {
        const u = new URL(loc);
        if (u.origin !== origin) continue;
        u.hash = "";
        urls.add(u.href);
      } catch {
        /* skip */
      }
    }
  };
  if (smRes.ok && smRes.status === 200 && smRes.body) {
    const parsed = parseSitemap(smRes.body);
    present = parsed.kind !== "unknown";
    if (parsed.kind === "index") {
      isIndex = true;
      const childUrls = parsed.locs.filter((l) => {
        try {
          return new URL(l).origin === origin;
        } catch {
          return false;
        }
      });
      children = childUrls.length;
      for (const child of childUrls.slice(0, SITEMAP_CHILD_CAP)) {
        const r = await safeFetch(child, fetchOpts(cfg, deps, { accept: xmlTypes }));
        if (r.ok && r.status === 200 && r.body) addLocs(parseSitemap(r.body).locs);
      }
    } else if (parsed.kind === "urlset") {
      addLocs(parsed.locs);
    }
  }
  state.sitemapUrls = [...urls];

  let httpsRedirect: SiteResult["httpsRedirect"] = "skipped";
  if (cfg.origin.startsWith("https:")) {
    const probe = await probeOnce(`http://${cfg.host}/`, cfg, deps);
    if (!probe) httpsRedirect = "error";
    else if (probe.status >= 300 && probe.status < 400 && probe.location && /^https:\/\//i.test(new URL(probe.location, `http://${cfg.host}/`).href)) {
      httpsRedirect = "ok";
    } else httpsRedirect = "missing";
  }

  const www: SiteResult["www"] = { status: "skipped", alternate: null };
  if (!isLoopbackHost(cfg.host) && cfg.host.split(".").length >= 2) {
    const altHost = cfg.host.startsWith("www.") ? cfg.host.slice(4) : `www.${cfg.host}`;
    const altUrl = `${new URL(origin).protocol}//${altHost}/`;
    www.alternate = altUrl;
    const probe = await probeOnce(altUrl, cfg, deps);
    if (!probe) www.status = "unreachable";
    else if (probe.status >= 300 && probe.status < 400 && probe.location) {
      const target = new URL(probe.location, altUrl);
      www.status = target.hostname === cfg.host ? "ok" : "inconsistent";
    } else if (probe.status >= 200 && probe.status < 300) www.status = "inconsistent";
    else www.status = "unreachable";
  }

  const llms = await safeFetch(`${origin}/llms.txt`, fetchOpts(cfg, deps, { accept: ["text/plain", "text/markdown"] }));

  state.site = {
    origin,
    robots: {
      present: robotsPresent,
      status: robotsRes.ok ? robotsRes.status : null,
      blocksAll: robotsPresent && blocksEverything(robots, "Googlebot"),
      sitemapsListed: robots.sitemaps.length,
      aiCrawlers: AI_CRAWLERS.map((c) => ({ ...c, blocked: robotsPresent && blocksEverything(robots, c.agent) })),
    },
    sitemap: { present, url: present ? sitemapUrl : null, isIndex, children, urls: urls.size },
    httpsRedirect,
    www,
    llmsTxt: llms.ok && llms.status === 200 && Boolean(llms.body?.trim()) && llms.contentType !== "text/html",
    storefront: state.prelaunch ? "prelaunch" : "open",
  };

  // Seed the queue: home page first, then the sitemap, skipping what robots.txt asks crawlers to avoid.
  const seen = new Set<string>();
  const queue: CrawlState["queue"] = [];
  const push = (url: string, fromSitemap: boolean) => {
    if (seen.has(url) || queue.length >= cfg.maxPages) return;
    if (!crawlable(state, url)) return;
    seen.add(url);
    queue.push({ url, fromSitemap });
  };
  push(cfg.siteUrl, urls.has(cfg.siteUrl));
  for (const u of urls) push(u, true);
  state.queue = queue;
  state.seen = [...seen];
  state.phase = "pages";
}

async function crawlOne(state: CrawlState, item: CrawlState["queue"][number], cfg: Cfg, deps: RunDeps) {
  const r = await safeFetch(item.url, fetchOpts(cfg, deps, { accept: ["text/html", "application/xhtml+xml"] }));
  const fetched = r.ok
    ? { ...item, finalUrl: r.finalUrl, status: r.status, error: null, redirects: r.redirects, timeMs: r.timeMs, bytes: r.bytes, contentType: r.contentType, body: r.body }
    : {
        ...item,
        finalUrl: item.url,
        // A redirect we refused to follow (e.g. to another site) is not an error page: keep its redirect status.
        status: r.refused && r.redirects.length ? r.redirects[r.redirects.length - 1].status : null,
        error: r.refused ? `Not followed: ${r.error}` : r.error,
        redirects: r.redirects,
        timeMs: 0,
        bytes: 0,
        contentType: "",
        body: null,
      };
  return analyzePage(fetched, cfg.origin);
}

function recordPage(state: CrawlState, cfg: Cfg, page: PageResult, links: string[]) {
  state.pages.push(page);
  const seen = new Set(state.seen);
  if (page.finalUrl !== page.url) seen.add(page.finalUrl);
  for (const link of links) {
    const sources = (state.linkSources[link] ??= []);
    if (sources.length < SOURCES_PER_LINK && !sources.includes(page.finalUrl)) sources.push(page.finalUrl);
    if (!seen.has(link) && state.pages.length + state.queue.length < cfg.maxPages && crawlable(state, link)) {
      seen.add(link);
      state.queue.push({ url: link, fromSitemap: false });
    }
  }
  state.seen = [...seen];
}

function buildLinkQueue(state: CrawlState): string[] {
  const crawled = new Set(state.pages.flatMap((p) => [p.url, p.finalUrl]));
  const out: string[] = [];
  const add = (u: string) => {
    if (out.length < LINK_CHECK_CAP && !crawled.has(u) && !out.includes(u) && crawlable(state, u)) out.push(u);
  };
  for (const u of Object.keys(state.linkSources)) add(u);
  for (const u of state.sitemapUrls) add(u);
  return out;
}

async function checkLink(url: string, cfg: Cfg, deps: RunDeps) {
  let r = await safeFetch(url, fetchOpts(cfg, deps, { method: "HEAD" }));
  if (r.ok && (r.status === 405 || r.status === 501)) r = await safeFetch(url, fetchOpts(cfg, deps, { accept: [] }));
  if (r.ok) return { status: r.status, error: null };
  return { status: null, error: r.refused ? null : r.error };
}

/** Runs work until the time budget is used or the crawl reaches "finalize". Mutates and returns the state. */
export async function runStep(state: CrawlState, cfg: Cfg, stepDeps: StepDeps = {}): Promise<CrawlState> {
  const deps: RunDeps = { ...stepDeps };
  // Storefront password: checked when the run starts, and signed in again at the start of every later step of a
  // pre-launch run. The cookies stay in this step's memory; only `prelaunch` is saved with the state.
  if (deps.storefront !== false && (state.phase === "site" || state.prelaunch)) {
    const access = await checkStorefrontAccess(cfg, {
      fetchImpl: deps.fetchImpl,
      lookup: deps.lookup,
      timeoutMs: deps.timeoutMs ?? REQUEST_TIMEOUT_MS,
      password: deps.password,
    });
    if (access.kind === "stop") {
      state.stop = access.code;
      return state;
    }
    if (access.kind === "signed_in") {
      deps.jar = access.jar;
      state.prelaunch = true;
    }
    // "open" part way through a pre-launch run means the store just launched: carry on without cookies.
  }
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? STEP_BUDGET_MS);
  // Only start a request if it can finish (time out) before the deadline. Every step does at least one
  // batch, so a run always moves forward even with a very small budget.
  let first = true;
  const room = () => {
    if (first) {
      first = false;
      return true;
    }
    return now() + (deps.timeoutMs ?? REQUEST_TIMEOUT_MS) < deadline;
  };

  if (state.phase === "site") {
    await sitePhase(state, cfg, deps);
    first = false;
  }
  while (state.phase === "pages" && room()) {
    if (!state.queue.length || state.pages.length >= cfg.maxPages) {
      state.queue = [];
      state.linkQueue = buildLinkQueue(state);
      state.phase = "links";
      break;
    }
    const batch = state.queue.splice(0, Math.min(CONCURRENCY, cfg.maxPages - state.pages.length));
    const results = await Promise.all(batch.map((item) => crawlOne(state, item, cfg, deps)));
    for (const { page, links } of results) recordPage(state, cfg, page, links);
  }
  while (state.phase === "links" && room()) {
    if (!state.linkQueue.length) {
      state.phase = "finalize";
      break;
    }
    const batch = state.linkQueue.splice(0, CONCURRENCY);
    const results = await Promise.all(batch.map((u) => checkLink(u, cfg, deps)));
    batch.forEach((u, i) => (state.linkResults[u] = results[i]));
  }
  return state;
}

export function finalizeAudit(state: CrawlState): { issues: Issue[]; summary: AuditSummary; pages: PageResult[]; site: SiteResult } {
  if (!state.site) throw new Error("The audit has no site results.");
  const prelaunch = Boolean(state.prelaunch);
  const issues = buildIssues({
    prelaunch,
    site: state.site,
    pages: state.pages,
    linkResults: state.linkResults,
    linkSources: state.linkSources,
    sitemapUrls: state.sitemapUrls,
  });
  const summary = scoreAudit(issues, state.pages.length);
  if (prelaunch) summary.prelaunch = true;
  return { issues, summary, pages: state.pages, site: state.site };
}

export function progressOf(state: CrawlState, cfg: Pick<Cfg, "maxPages">): { done: number; planned: number } {
  const planned = Math.min(cfg.maxPages, state.pages.length + state.queue.length);
  return { done: state.pages.length, planned: Math.max(planned, state.pages.length) };
}

