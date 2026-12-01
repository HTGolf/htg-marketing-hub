/**
 * Press releases and backlinks: the structured-output schema for the draft, the clean-up applied to what the
 * model returns, the boilerplate built from the brand vision, plain-text export, bulk backlink parsing and
 * reading a backlink page. Pure: no network or database here.
 */
import { z } from "zod";
import { extractSection } from "@/lib/brand";
import { parseHtml } from "./html";

export const QUOTE_PLACEHOLDER = "[QUOTE FROM HARRY TAYLOR]";
export const CONTACT_PLACEHOLDER = "Media contact: [NAME], [EMAIL], [PHONE]";
export const HEADLINE_MAX = 100;
export const BODY_WORDS = [400, 600] as const;
export const MAX_KEYWORDS = 5;
export const MAX_ANCHORS = 5;

export const pressDraftSchema = z.object({
  headline: z.string(),
  subheadline: z.string(),
  dateline: z.string(),
  body: z.string(),
  anchors: z.array(z.object({ text: z.string(), url: z.string() })),
  keywords: z.array(z.string()),
});
export type PressDraftOutput = z.infer<typeof pressDraftSchema>;

export interface PressDraft {
  headline: string;
  subheadline: string;
  dateline: string;
  body: string;
  anchors: { text: string; url: string }[];
  keywords: string[];
}

export interface PressRelease extends PressDraft {
  id: string;
  item_id: string | null;
  topic: string;
  boilerplate: string;
  contact: string;
  status: "draft" | "submitted" | "published";
  submitted_on: string | null;
  cost_usd: number | null;
  package_name: string;
  report_url: string;
  drafted_at: string | null;
  created_at: string;
  updated_at: string;
}

export const PRESS_STATUSES = ["draft", "submitted", "published"] as const;

/** Markdown the model sometimes adds, removed so the text pastes cleanly into a submission form. */
export function stripMarkdown(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "- ");
}

const oneLine = (s: string) => stripMarkdown(s).replace(/\s+/g, " ").trim();

/** Cuts at a word boundary, without a dangling separator. */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const at = cut.lastIndexOf(" ");
  return (at > max * 0.6 ? cut.slice(0, at) : s.slice(0, max)).replace(/[\s,;:|–—-]+$/, "");
}

/**
 * Any quotation of five or more words becomes the placeholder: the model must not put words in anyone's mouth.
 * Short quoted terms ("the wedge guy") are kept.
 */
export function replaceInventedQuotes(text: string): string {
  return text.replace(/(["“])([^"“”\n]{3,800}?)(["”])/g, (m, _o, inner: string) => {
    if (inner.trim().startsWith("[") && inner.trim().endsWith("]")) return m;
    return inner.trim().split(/\s+/).length >= 5 ? QUOTE_PLACEHOLDER : m;
  });
}

export function wordCount(s: string): number {
  return s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Sentences worth a second look before sending: numbers, superlatives, awards, rankings. */
export function reviewFlags(body: string): string[] {
  const sentences = body.replace(/\n+/g, " ").split(/(?<=[.!?])\s+/);
  const risky = /\d|%|\b(award|awarded|best[- ]selling|number one|#1|leading|largest|first[- ]ever|only|world'?s|guarantee|proven|clinically)\b/i;
  return sentences.filter((s) => risky.test(s) && !s.includes(QUOTE_PLACEHOLDER)).map((s) => s.trim()).filter(Boolean).slice(0, 8);
}

/** Keeps only addresses on the audited site (and, when known, ones the audit actually found). */
export function cleanAnchors(anchors: { text: string; url: string }[], origin: string | null, known: string[]): { text: string; url: string }[] {
  if (!origin) return [];
  const knownSet = new Set(known.map((u) => u.replace(/\/$/, "")));
  const out: { text: string; url: string }[] = [];
  const seen = new Set<string>();
  for (const a of anchors) {
    let u: URL;
    try {
      u = new URL(a.url.trim(), origin);
    } catch {
      continue;
    }
    if (u.origin !== origin) continue;
    u.hash = "";
    const href = u.href;
    if (knownSet.size && !knownSet.has(href.replace(/\/$/, ""))) continue;
    const text = clip(oneLine(a.text).replace(/^["“]|["”]$/g, ""), 80);
    if (!text || seen.has(href)) continue;
    seen.add(href);
    out.push({ text, url: href });
    if (out.length === MAX_ANCHORS) break;
  }
  return out;
}

export function cleanKeywords(list: string[]): string[] {
  const out: string[] = [];
  for (const k of list) {
    const v = oneLine(k).replace(/^["'#]+|["']+$/g, "").toLowerCase().slice(0, 60).trim();
    if (v && !out.includes(v)) out.push(v);
    if (out.length === MAX_KEYWORDS) break;
  }
  return out;
}

export function normalizePressDraft(out: PressDraftOutput, opts: { origin: string | null; knownUrls: string[] }): PressDraft {
  const body = replaceInventedQuotes(stripMarkdown(out.body))
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]*\n[ \t]*/g, " ").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
  return {
    headline: clip(replaceInventedQuotes(oneLine(out.headline)), HEADLINE_MAX),
    subheadline: clip(replaceInventedQuotes(oneLine(out.subheadline)), 250),
    dateline: clip(oneLine(out.dateline), 120),
    body,
    anchors: cleanAnchors(out.anchors, opts.origin, opts.knownUrls),
    keywords: cleanKeywords(out.keywords),
  };
}

/** "About Harry Taylor Golf", built only from the brand vision so it never contains invented claims. */
export function buildBoilerplate(brandVision: string, siteUrl: string | null): string {
  const mission = extractSection(brandVision, "Brand Mission").replace(/\s+/g, " ").trim();
  const different = extractSection(brandVision, "What Makes HTG Different").replace(/\s+/g, " ").trim();
  const parts = [
    "About Harry Taylor Golf",
    [mission && `Harry Taylor Golf's mission: ${mission.replace(/^./, (c) => c.toLowerCase())}`, different].filter(Boolean).join(" ") ||
      "Harry Taylor Golf designs premium golf equipment.",
  ];
  if (siteUrl) parts.push(`Learn more at ${siteUrl.replace(/\/$/, "")}.`);
  return parts.join("\n");
}

/** Clean text for pasting into BrandPush (or any press release form). */
export function pressPlainText(r: Pick<PressRelease, "headline" | "subheadline" | "dateline" | "body" | "boilerplate" | "contact">): string {
  const lines: string[] = [];
  if (r.headline.trim()) lines.push(r.headline.trim());
  if (r.subheadline.trim()) lines.push(r.subheadline.trim());
  lines.push("");
  const body = r.body.trim();
  lines.push(r.dateline.trim() && body ? `${r.dateline.trim()} – ${body}` : r.dateline.trim() || body);
  if (r.boilerplate.trim()) lines.push("", r.boilerplate.trim());
  if (r.contact.trim()) lines.push("", r.contact.trim());
  lines.push("", "###");
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "press-release"
  );
}

export const PRESS_CHECKLIST = [
  "Every [PLACEHOLDER] is replaced, including the quote. Use only words Harry actually said or approved.",
  "Every number, claim and product detail is checked against the product pages. Remove anything you can't back up.",
  "The headline says what is new in plain words and is under 100 characters.",
  "The links go to live pages on the store (run the audit first) and the link text reads naturally.",
  "The contact details are a real person and inbox that someone checks.",
  "Images: have a high-resolution product photo and a logo ready to upload with the release.",
  "Release date and time zone chosen; nothing is announced before it is actually available.",
  "Read it once out loud. Cut anything that sounds like an ad: press releases are written as news.",
] as const;

// ---------------------------------------------------------------- backlinks

export const DOFOLLOW_VALUES = ["yes", "no", "unknown"] as const;
export type Dofollow = (typeof DOFOLLOW_VALUES)[number];

export interface BacklinkInput {
  url: string;
  outlet: string;
  found_on: string | null;
  dofollow: Dofollow;
}

/** Backlinks are https pages; plain http only for the local mock site in end-to-end tests (SEO_ALLOW_LOCAL). */
export function isTrackableUrl(s: string, allowLocal = false): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "https:" || (allowLocal && u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname));
  } catch {
    return false;
  }
}

const isoDate = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null);

/**
 * One backlink per line: URL, outlet, date (YYYY-MM-DD), dofollow (yes/no). Tabs or commas; everything but the
 * URL is optional. Lines that don't start with an https address are skipped and reported.
 */
export function parseBacklinkBulk(text: string, opts: { allowLocal?: boolean } = {}): { rows: BacklinkInput[]; skipped: string[] } {
  const rows: BacklinkInput[] = [];
  const skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = (line.includes("\t") ? line.split("\t") : line.split(",")).map((c) => c.trim());
    const url = cells[0];
    if (!isTrackableUrl(url, opts.allowLocal)) {
      if (!/^url\b/i.test(line)) skipped.push(line.slice(0, 120));
      continue;
    }
    const follow = (cells[3] ?? "").toLowerCase();
    rows.push({
      url: url.slice(0, 2000),
      outlet: (cells[1] ?? "").slice(0, 200),
      found_on: isoDate(cells[2] ?? ""),
      dofollow: /^(yes|y|dofollow|true)$/.test(follow) ? "yes" : /^(no|n|nofollow|false|sponsored)$/.test(follow) ? "no" : "unknown",
    });
    if (rows.length === 200) break;
  }
  return { rows, skipped };
}

export interface BacklinkFinding {
  linked: boolean;
  rel: string | null;
  /** null when no link was found */
  dofollow: boolean | null;
}

/** Looks for a link to the site (either www or bare host) and reads its rel. Any followed link wins. */
export function findLinkToSite(html: string, pageUrl: string, siteHost: string): BacklinkFinding {
  const bare = siteHost.replace(/^www\./, "").toLowerCase();
  const page = parseHtml(html);
  let found: BacklinkFinding = { linked: false, rel: null, dofollow: null };
  for (const a of page.anchors) {
    let host: string;
    try {
      host = new URL(a.href, pageUrl).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (host.replace(/^www\./, "") !== bare) continue;
    const rels = a.rel.split(/\s+/).filter(Boolean);
    const follow = !rels.some((r) => r === "nofollow" || r === "sponsored" || r === "ugc");
    if (follow) return { linked: true, rel: a.rel || null, dofollow: true };
    found = { linked: true, rel: a.rel || null, dofollow: false };
  }
  return found;
}

/** The dofollow answer to count: the last check's finding if there is one, else what was entered. */
export function effectiveDofollow(b: { dofollow: Dofollow; check_status: string; check_rel: string | null }): Dofollow {
  if (b.check_status === "live") {
    const rels = (b.check_rel ?? "").split(/\s+/);
    return rels.some((r) => r === "nofollow" || r === "sponsored" || r === "ugc") ? "no" : "yes";
  }
  return b.dofollow;
}

export interface BacklinkRow {
  id: string;
  press_id: string;
  url: string;
  outlet: string;
  found_on: string | null;
  dofollow: Dofollow;
  check_status: "unchecked" | "live" | "no_link" | "gone" | "error" | "refused";
  check_rel: string | null;
  check_detail: string | null;
  checked_at: string | null;
  created_at: string;
}

/**
 * Totals across releases. Live = the last check found the page up and still linking. Dofollow counts live links
 * without nofollow/sponsored/ugc, plus unchecked links entered as dofollow.
 */
export function pressTotals(releases: { cost_usd: number | string | null }[], links: BacklinkRow[]) {
  const live = links.filter((l) => l.check_status === "live");
  const dofollow = links.filter((l) => (l.check_status === "live" || l.check_status === "unchecked") && effectiveDofollow(l) === "yes");
  const spend = releases.reduce((s, r) => s + (Number(r.cost_usd) || 0), 0);
  return { links: links.length, live: live.length, dofollow: dofollow.length, spend: Math.round(spend * 100) / 100 };
}
