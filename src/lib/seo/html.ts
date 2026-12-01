/**
 * A small, tolerant HTML reader for the audit. It does not build a tree and never runs scripts: it scans tags
 * and attributes with a forgiving pattern, which is all the SEO checks need (meta tags, links, headings, images,
 * JSON-LD, visible word count). Broken markup degrades to "not found", never to an exception.
 */

export interface Tag {
  name: string;
  attrs: Record<string, string>;
}

export interface ParsedPage {
  lang: string | null;
  title: string | null;
  titleCount: number;
  metas: Tag[];
  links: Tag[];
  anchors: { href: string; rel: string; text: string }[];
  images: { src: string; alt: string | null }[];
  headings: { level: number; text: string }[];
  jsonLd: string[];
  /** src/href values that load resources (scripts, styles, images, iframes, media). */
  resources: string[];
  wordCount: number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k.startsWith("#x")) return safeChar(parseInt(k.slice(2), 16), m);
    if (k.startsWith("#")) return safeChar(parseInt(k.slice(1), 10), m);
    return ENTITIES[k] ?? m;
  });
}
function safeChar(code: number, fallback: string) {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return fallback;
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

const squash = (s: string) => decodeEntities(s).replace(/\s+/g, " ").trim();
const stripTags = (s: string) => s.replace(/<[^>]*>/g, " ");

const ATTR_RE = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

export function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of src.matchAll(ATTR_RE)) {
    const name = m[1].toLowerCase();
    if (name in out) continue;
    out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

const TAG_RE = /<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;

export function parseHtml(html: string): ParsedPage {
  // Comments and CDATA hide markup; drop them first.
  const clean = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, " ");

  // Pull out raw-text elements so their contents are not scanned as tags or counted as words.
  const jsonLd: string[] = [];
  const resources: string[] = [];
  const noRaw = clean.replace(
    /<(script|style|noscript|template|textarea|svg)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi,
    (_m, name: string, attrSrc: string, body: string) => {
      const attrs = parseAttrs(attrSrc);
      if (name.toLowerCase() === "script") {
        if ((attrs.type ?? "").toLowerCase().trim() === "application/ld+json") jsonLd.push(body.trim());
        if (attrs.src) resources.push(attrs.src);
      }
      return " ";
    },
  );

  const metas: Tag[] = [];
  const links: Tag[] = [];
  const images: ParsedPage["images"] = [];
  let lang: string | null = null;
  for (const m of noRaw.matchAll(TAG_RE)) {
    const name = m[1].toLowerCase();
    if (name === "meta" || name === "link" || name === "img" || name === "html" || name === "iframe" || name === "source" || name === "video" || name === "audio" || name === "embed") {
      const attrs = parseAttrs(m[2] ?? "");
      if (name === "meta") metas.push({ name, attrs });
      else if (name === "link") {
        links.push({ name, attrs });
        const rel = (attrs.rel ?? "").toLowerCase();
        if (attrs.href && /stylesheet|icon|preload|modulepreload/.test(rel)) resources.push(attrs.href);
      } else if (name === "img") {
        images.push({ src: attrs.src ?? "", alt: "alt" in attrs ? attrs.alt : null });
        if (attrs.src) resources.push(attrs.src);
      } else if (name === "html") {
        if (lang === null) lang = attrs.lang?.trim() || null;
      } else if (attrs.src) resources.push(attrs.src);
    }
  }

  const anchors: ParsedPage["anchors"] = [];
  for (const m of noRaw.matchAll(/<a\b((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*>([\s\S]*?)(?=<\/a\s*>|<a\b)/gi)) {
    const attrs = parseAttrs(m[1] ?? "");
    if (attrs.href === undefined) continue;
    anchors.push({ href: attrs.href.trim(), rel: (attrs.rel ?? "").toLowerCase().trim(), text: squash(stripTags(m[2] ?? "")).slice(0, 200) });
  }

  const headings: ParsedPage["headings"] = [];
  for (const m of noRaw.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)) {
    headings.push({ level: Number(m[1]), text: squash(stripTags(m[2])) });
  }

  const titles = [...noRaw.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)];
  // Inline SVG (and its <title>) was removed with the raw-text elements above.
  const pageTitles = titles;
  const title = pageTitles.length ? squash(pageTitles[0][1]) : null;

  const bodyMatch = /<body\b[^>]*>([\s\S]*)$/i.exec(noRaw);
  const bodyText = squash(stripTags((bodyMatch ? bodyMatch[1] : noRaw).replace(/<head\b[\s\S]*?<\/head\s*>/i, " ")));
  const wordCount = bodyText ? bodyText.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;

  return { lang, title, titleCount: pageTitles.length, metas, links, anchors, images, headings, jsonLd, resources, wordCount };
}

/** <meta name|property=key content=...>, case-insensitive. First match wins. */
export function metaContent(page: ParsedPage, key: string): string | null {
  const k = key.toLowerCase();
  const tag = page.metas.find((m) => (m.attrs.name ?? m.attrs.property ?? "").toLowerCase() === k);
  return tag ? (tag.attrs.content ?? "").trim() : null;
}

export function metaCount(page: ParsedPage, key: string): number {
  const k = key.toLowerCase();
  return page.metas.filter((m) => (m.attrs.name ?? m.attrs.property ?? "").toLowerCase() === k).length;
}

export function linkRel(page: ParsedPage, rel: string): Tag[] {
  return page.links.filter((l) => (l.attrs.rel ?? "").toLowerCase().split(/\s+/).includes(rel));
}
