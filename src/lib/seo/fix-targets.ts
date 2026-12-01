/**
 * Which audit findings the hub can fix in Shopify directly, and where. Pure, so it is unit tested.
 *
 * An audited address maps to a Shopify resource by its handle:
 *   /products/<handle>                      product   (also /collections/<c>/products/<handle>)
 *   /collections/<handle>                   collection (not the theme-generated all, vendors, types)
 *   /pages/<handle>                         page
 *   /blogs/<blog>/<article>                 article
 * An optional market or language prefix (/en, /en-us) is allowed. Anything else (home, search, cart, policies,
 * blog listings, tag pages, theme-generated pages) maps to nothing and stays on the checklist with instructions.
 */

export type ResourceType = "product" | "collection" | "page" | "article";
export type FixField = "seo_title" | "seo_description" | "image_alt";

export interface ResourceRef {
  type: ResourceType;
  handle: string;
  /** Articles only: the blog's handle. */
  blog?: string;
}

export const FIELD_LABELS: Record<FixField, string> = {
  seo_title: "SEO title",
  seo_description: "Meta description",
  image_alt: "Image alt text",
};

export const RESOURCE_LABELS: Record<ResourceType, string> = {
  product: "Product",
  collection: "Collection",
  page: "Page",
  article: "Blog post",
};

/** Audit checks the Fix button can act on, and the field each one changes. */
export const FIXABLE_CODES: Record<string, FixField> = {
  title_missing: "seo_title",
  title_length: "seo_title",
  title_duplicate: "seo_title",
  description_missing: "seo_description",
  description_length: "seo_description",
  description_duplicate: "seo_description",
  images_missing_alt: "image_alt",
};

/** Collections Shopify's theme renders itself (no editable collection behind them). */
const GENERATED_COLLECTIONS = new Set(["all", "vendors", "types", "frontpage"]);

const HANDLE = /^[a-z0-9][a-z0-9_-]*$/i;

function decodeHandle(seg: string | undefined): string | null {
  if (!seg) return null;
  let h: string;
  try {
    h = decodeURIComponent(seg).toLowerCase();
  } catch {
    return null;
  }
  return HANDLE.test(h) && h.length <= 255 ? h : null;
}

/**
 * The Shopify resource behind an audited address on `origin`, or null. Query strings and fragments are ignored;
 * addresses on another origin never map.
 */
export function resourceForUrl(url: string, origin: string): ResourceRef | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== origin) return null;
  let segs = u.pathname.split("/").filter(Boolean);
  // Market / language prefix: /en, /en-us, /fr-ca.
  if (segs.length > 1 && /^[a-z]{2}(-[a-z]{2})?$/i.test(segs[0]) && ["products", "collections", "pages", "blogs"].includes(segs[1])) {
    segs = segs.slice(1);
  }
  const [a, b, c, d, ...rest] = segs;
  if (a === "products" && segs.length === 2) {
    const handle = decodeHandle(b);
    return handle ? { type: "product", handle } : null;
  }
  if (a === "collections" && segs.length === 4 && c === "products" && !rest.length) {
    const handle = decodeHandle(d);
    return handle ? { type: "product", handle } : null;
  }
  if (a === "collections" && segs.length === 2) {
    const handle = decodeHandle(b);
    return handle && !GENERATED_COLLECTIONS.has(handle) ? { type: "collection", handle } : null;
  }
  if (a === "pages" && segs.length === 2) {
    const handle = decodeHandle(b);
    return handle ? { type: "page", handle } : null;
  }
  if (a === "blogs" && segs.length === 3 && c !== "tagged") {
    const blog = decodeHandle(b);
    const handle = decodeHandle(c);
    return blog && handle ? { type: "article", handle, blog } : null;
  }
  return null;
}

/**
 * Whether the hub can change `field` on this kind of resource at all. Pages have no image field (their images are
 * inside the page's HTML), so their alt text stays on the checklist.
 */
export function canFixField(type: ResourceType, field: FixField): boolean {
  if (field === "image_alt") return type !== "page";
  return true;
}

// ---------------------------------------------------------------- scopes

/**
 * Admin API write scopes each fix needs (shopify.dev Admin GraphQL reference, 2026-10):
 * - productUpdate, collectionUpdate: write_products
 * - pageUpdate, articleUpdate: write_content or write_online_store_pages
 * - fileUpdate (alt text of product images): write_files or write_themes
 * metafieldsDelete (clearing an SEO title or description) needs the same access as updating its owner.
 * Each entry lists the scopes that satisfy it; the first is the one the hub asks for.
 */
export function scopesFor(type: ResourceType, field: FixField): string[] {
  if (type === "product" && field === "image_alt") return ["write_files", "write_themes"];
  if (type === "product" || type === "collection") return ["write_products"];
  return ["write_content", "write_online_store_pages"];
}

/** Every scope the Fix buttons can need, in the order the setup panel lists them. */
export const FIX_SCOPES = ["write_products", "write_content", "write_files"] as const;

const ALL_COMBOS: [ResourceType, FixField][] = [
  ["product", "seo_title"],
  ["product", "image_alt"],
  ["collection", "seo_title"],
  ["page", "seo_title"],
];

export function hasAnyScope(granted: readonly string[], options: readonly string[]): boolean {
  return options.some((s) => granted.includes(s));
}

export function canWrite(granted: readonly string[] | null, type: ResourceType, field: FixField): boolean {
  return Boolean(granted) && hasAnyScope(granted!, scopesFor(type, field));
}

/** The scopes to add (by their usual name) so every Fix button works. Empty when nothing is missing. */
export function missingFixScopes(granted: readonly string[]): string[] {
  const missing = new Set<string>();
  for (const [type, field] of ALL_COMBOS) {
    const opts = scopesFor(type, field);
    if (!hasAnyScope(granted, opts)) missing.add(opts[0]);
  }
  return FIX_SCOPES.filter((s) => missing.has(s));
}

/** What the SEO page knows about the Shopify app's write access (read once per minute, never written). */
export type FixAccess =
  | { kind: "not_connected" }
  | { kind: "unknown" }
  | { kind: "ok"; granted: string[]; missing: string[] };
