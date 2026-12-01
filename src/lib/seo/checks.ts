/** Per-page analysis: one fetched page in, one PageResult (plus its internal links) out. Pure. */
import { linkRel, metaContent, metaCount, parseHtml, type ParsedPage } from "./html";
import type { PageResult } from "./types";
import type { RedirectHop } from "./url-safety";

const SKIP_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|mp4|mov|webm|mp3|css|js|mjs|json|xml|txt|woff2?|ttf|eot)$/i;

/** Normalises an internal address for crawling: same origin only, no hash, no query, no file downloads. */
export function normalizeInternal(href: string, base: string, origin: string): string | null {
  const h = href.trim();
  if (!h || /^(mailto|tel|javascript|data|sms|ftp):/i.test(h) || h.startsWith("#")) return null;
  let u: URL;
  try {
    u = new URL(h, base);
  } catch {
    return null;
  }
  if (u.origin !== origin) return null;
  // Query strings are mostly filters, sort orders and variants: crawling them only finds duplicates.
  if (u.search) return null;
  if (SKIP_EXT.test(u.pathname)) return null;
  u.hash = "";
  return u.href;
}

export function sameDocument(a: string, b: string): boolean {
  const norm = (s: string) => {
    try {
      const u = new URL(s);
      u.hash = "";
      return u.href.replace(/\/$/, "");
    } catch {
      return s;
    }
  };
  return norm(a) === norm(b);
}

const HREFLANG_RE = /^(x-default|[a-z]{2,3}(-[a-z0-9]{2,8})*)$/i;

interface JsonLdInfo {
  types: string[];
  errors: number;
  problems: string[];
}

function collectTypes(node: unknown, out: Record<string, unknown>[]): void {
  if (Array.isArray(node)) {
    for (const n of node) collectTypes(n, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  if (obj["@type"]) out.push(obj);
  if (obj["@graph"]) collectTypes(obj["@graph"], out);
}

const typeNames = (o: Record<string, unknown>) => (Array.isArray(o["@type"]) ? o["@type"] : [o["@type"]]).map(String);

export function readJsonLd(blocks: string[]): JsonLdInfo {
  const types = new Set<string>();
  const problems: string[] = [];
  let errors = 0;
  for (const raw of blocks) {
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      errors += 1;
      continue;
    }
    const nodes: Record<string, unknown>[] = [];
    collectTypes(data, nodes);
    for (const n of nodes) {
      for (const t of typeNames(n)) {
        types.add(t);
        if (t === "Product") {
          if (!n.name) problems.push("Product has no name");
          if (!n.offers) problems.push("Product has no offers (price)");
        }
        if (t === "BreadcrumbList" && !Array.isArray(n.itemListElement)) problems.push("BreadcrumbList has no items");
        if (t === "FAQPage") {
          const q = Array.isArray(n.mainEntity) ? n.mainEntity : n.mainEntity ? [n.mainEntity] : [];
          if (!q.length) problems.push("FAQPage has no questions");
          else if (q.some((x) => !x || typeof x !== "object" || !(x as Record<string, unknown>).acceptedAnswer)) {
            problems.push("FAQPage has a question without an answer");
          }
        }
        if (t === "Organization" && !n.name) problems.push("Organization has no name");
      }
    }
  }
  return { types: [...types].sort(), errors, problems: [...new Set(problems)] };
}

function headingSkips(page: ParsedPage): string[] {
  const out: string[] = [];
  let prev = 0;
  for (const h of page.headings) {
    if (prev && h.level > prev + 1) out.push(`H${prev} to H${h.level}`);
    prev = h.level;
  }
  return [...new Set(out)];
}

export interface FetchedPage {
  url: string;
  finalUrl: string;
  fromSitemap: boolean;
  status: number | null;
  error: string | null;
  redirects: RedirectHop[];
  timeMs: number;
  bytes: number;
  contentType: string;
  body: string | null;
}

const EMPTY: Omit<PageResult, "url" | "finalUrl" | "fromSitemap" | "status" | "error" | "redirects" | "timeMs" | "bytes"> = {
  html: false,
  title: null,
  titleCount: 0,
  description: null,
  h1Count: 0,
  headingSkips: [],
  canonical: null,
  canonicalCount: 0,
  noindex: false,
  nosnippet: false,
  imagesTotal: 0,
  imagesMissingAlt: 0,
  og: { title: false, description: false, image: false },
  twitterCard: false,
  schemaTypes: [],
  jsonLdErrors: 0,
  schemaProblems: [],
  lang: null,
  viewport: false,
  hreflangCount: 0,
  hreflangProblems: [],
  wordCount: 0,
  mixedContent: 0,
  linksOut: 0,
};

export function analyzePage(f: FetchedPage, origin: string): { page: PageResult; links: string[] } {
  const base: PageResult = {
    ...EMPTY,
    url: f.url,
    finalUrl: f.finalUrl,
    fromSitemap: f.fromSitemap,
    status: f.status,
    error: f.error,
    redirects: f.redirects,
    timeMs: f.timeMs,
    bytes: f.bytes,
  };
  if (f.body === null || f.status === null || f.status >= 400 || !/html/.test(f.contentType)) {
    return { page: base, links: [] };
  }
  const p = parseHtml(f.body);
  const robots = [metaContent(p, "robots"), metaContent(p, "googlebot")].filter(Boolean).join(",").toLowerCase();
  const canonicals = linkRel(p, "canonical");
  let canonical: string | null = null;
  if (canonicals[0]?.attrs.href) {
    try {
      canonical = new URL(canonicals[0].attrs.href, f.finalUrl).href;
    } catch {
      canonical = canonicals[0].attrs.href;
    }
  }
  const alternates = linkRel(p, "alternate").filter((l) => l.attrs.hreflang !== undefined);
  const hreflangProblems: string[] = [];
  for (const a of alternates) {
    const code = a.attrs.hreflang.trim();
    if (!HREFLANG_RE.test(code)) hreflangProblems.push(`"${code}" is not a valid language code`);
    if (!/^https?:\/\//i.test(a.attrs.href ?? "")) hreflangProblems.push(`${code} does not use a full address`);
  }
  if (alternates.length && !alternates.some((a) => sameDocument(new URL(a.attrs.href ?? "", f.finalUrl).href, f.finalUrl))) {
    hreflangProblems.push("no hreflang entry points back to this page");
  }
  const ld = readJsonLd(p.jsonLd);
  const https = f.finalUrl.startsWith("https:");
  const links = new Set<string>();
  for (const a of p.anchors) {
    const n = normalizeInternal(a.href, f.finalUrl, origin);
    if (n) links.add(n);
  }
  const page: PageResult = {
    ...base,
    html: true,
    title: p.title,
    titleCount: p.titleCount,
    description: metaContent(p, "description"),
    h1Count: p.headings.filter((h) => h.level === 1).length,
    headingSkips: headingSkips(p),
    canonical,
    canonicalCount: canonicals.length,
    noindex: /\b(noindex|none)\b/.test(robots),
    nosnippet: /\bnosnippet\b|max-snippet\s*:\s*0\b/.test(robots),
    imagesTotal: p.images.length,
    imagesMissingAlt: p.images.filter((i) => i.alt === null).length,
    og: {
      title: Boolean(metaContent(p, "og:title")),
      description: Boolean(metaContent(p, "og:description")),
      image: Boolean(metaContent(p, "og:image")),
    },
    twitterCard: metaCount(p, "twitter:card") > 0,
    schemaTypes: ld.types,
    jsonLdErrors: ld.errors,
    schemaProblems: ld.problems,
    lang: p.lang,
    viewport: Boolean(metaContent(p, "viewport")),
    hreflangCount: alternates.length,
    hreflangProblems: [...new Set(hreflangProblems)],
    wordCount: p.wordCount,
    mixedContent: https ? p.resources.filter((r) => /^http:\/\//i.test(r.trim())).length : 0,
    linksOut: links.size,
  };
  return { page, links: [...links] };
}
