/**
 * Reading and writing SEO titles, meta descriptions and image alt text in Shopify (Admin GraphQL API, the version
 * in SHOPIFY_API_VERSION). Server only. Every read here is live (never from the crawl), and every write is called
 * only by fix-service.ts after a signed-in person pressed Approve or Undo.
 *
 * Verified against shopify.dev, Admin GraphQL 2026-10:
 * - productByIdentifier(identifier: {handle}), collectionByIdentifier(identifier: {handle}),
 *   pages(query: "handle:..."), articles(query: "handle:...") for the reads
 * - productUpdate(product: {id, seo: {title|description}}), collectionUpdate(collection: {id, seo}) (write_products)
 * - pageUpdate(id, page: {metafields}), articleUpdate(id, article: {metafields}) with the global.title_tag and
 *   global.description_tag metafields, type single_line_text_field (write_content or write_online_store_pages;
 *   "Optimize storefront SEO" guide)
 * - fileUpdate(files: [{id, alt}]) for product images (write_files or write_themes; productUpdateMedia is deprecated)
 * - collectionUpdate(collection: {id, image: {id, altText}}) and articleUpdate(id, article: {image: {altText, url}})
 *   for the collection and article images
 * - metafieldsDelete(metafields: [{ownerId, namespace, key}]) to clear a title or description (same access as the owner)
 */
import { graphql, grantedScopes, ShopifyAccessDenied } from "@/lib/metrics/shopify";
import { readShopifyConfig } from "@/lib/metrics/shopify-parse";
import { SourceError } from "@/lib/metrics/source-error";
import type { FixField, ResourceRef, ResourceType } from "./fix-targets";

/** What the fix service needs from Shopify. The live one is below; tests pass a fake. */
export interface AdminClient {
  request<T>(query: string, variables: Record<string, unknown>): Promise<T>;
  /** Granted scope handles, or null when they can't be read. */
  scopes(): Promise<string[] | null>;
}

export class ShopifyDenied extends Error {
  constructor() {
    super("Shopify refused the change: the app is missing a permission (scope).");
    this.name = "ShopifyDenied";
  }
}

/** The configured store, or null when Shopify isn't connected. */
export function liveAdminClient(): AdminClient | null {
  const cfg = readShopifyConfig();
  if (!cfg.ok) return null;
  return {
    async request<T>(query: string, variables: Record<string, unknown>) {
      try {
        return await graphql<T>(cfg.baseUrl, cfg.auth, query, variables);
      } catch (e) {
        if (e instanceof ShopifyAccessDenied) throw new ShopifyDenied();
        throw e;
      }
    },
    scopes: () => grantedScopes(cfg.baseUrl, cfg.auth),
  };
}

// Granted scopes for the SEO page (one small read, kept for a minute per server instance).
let scopeCache: { at: number; scopes: string[] | null } | null = null;
export async function cachedScopes(client: AdminClient, now = Date.now()): Promise<string[] | null> {
  if (scopeCache && now - scopeCache.at < 60_000) return scopeCache.scopes;
  const scopes = await client.scopes().catch(() => null);
  scopeCache = { at: now, scopes };
  return scopes;
}
export function forgetScopes() {
  scopeCache = null;
}

export interface LiveImage {
  id: string;
  /** media: a product image (fileUpdate); collection_image / article_image: the resource's one image. */
  kind: "media" | "collection_image" | "article_image";
  alt: string;
  url: string | null;
}

export interface LiveTarget {
  type: ResourceType;
  id: string;
  handle: string;
  title: string;
  /** The custom SEO values; "" when not set (Shopify then falls back to the title and the description). */
  seoTitle: string;
  seoDescription: string;
  images: LiveImage[];
  /** Plain text of the description or body, cut short: the AI draft's context. */
  excerpt: string;
}

export const MAX_IMAGES = 30;
const EXCERPT_CHARS = 600;

const PRODUCT = /* GraphQL */ `
  query SeoFixProduct($handle: String!) {
    productByIdentifier(identifier: { handle: $handle }) {
      id
      title
      handle
      description(truncateAt: ${EXCERPT_CHARS})
      seo { title description }
      media(first: ${MAX_IMAGES}) { nodes { id alt mediaContentType preview { image { url } } } }
    }
  }
`;
const COLLECTION = /* GraphQL */ `
  query SeoFixCollection($handle: String!) {
    collectionByIdentifier(identifier: { handle: $handle }) {
      id
      title
      handle
      description
      seo { title description }
      image { id altText url }
    }
  }
`;
const PAGE = /* GraphQL */ `
  query SeoFixPage($query: String!) {
    pages(first: 5, query: $query) {
      nodes {
        id
        title
        handle
        body
        titleTag: metafield(namespace: "global", key: "title_tag") { value }
        descriptionTag: metafield(namespace: "global", key: "description_tag") { value }
      }
    }
  }
`;
const ARTICLE = /* GraphQL */ `
  query SeoFixArticle($query: String!) {
    articles(first: 10, query: $query) {
      nodes {
        id
        title
        handle
        body
        blog { handle }
        image { altText url }
        titleTag: metafield(namespace: "global", key: "title_tag") { value }
        descriptionTag: metafield(namespace: "global", key: "description_tag") { value }
      }
    }
  }
`;

const s = (v: unknown) => (typeof v === "string" ? v : "");
/** HTML to a short plain-text excerpt (tags dropped, entities for spaces and quotes decoded). */
export function plainExcerpt(html: string, max = EXCERPT_CHARS): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/** A search term value is quoted so a handle can't add search operators. Handles are already [a-z0-9_-]. */
const handleQuery = (handle: string) => `handle:${JSON.stringify(handle)}`;

type Node = Record<string, unknown>;

/** Reads the resource behind an address, live. Null when the store has no such resource. */
export async function loadLiveTarget(client: AdminClient, ref: ResourceRef): Promise<LiveTarget | null> {
  if (ref.type === "product") {
    const d = await client.request<{ productByIdentifier?: Node | null }>(PRODUCT, { handle: ref.handle });
    const p = d.productByIdentifier;
    if (!p) return null;
    const seo = (p.seo ?? {}) as Node;
    const nodes = (((p.media ?? {}) as Node).nodes ?? []) as Node[];
    return {
      type: "product",
      id: s(p.id),
      handle: s(p.handle),
      title: s(p.title),
      seoTitle: s(seo.title),
      seoDescription: s(seo.description),
      images: nodes
        .filter((m) => m.mediaContentType === "IMAGE")
        .map((m) => ({ id: s(m.id), kind: "media" as const, alt: s(m.alt), url: s((((m.preview ?? {}) as Node).image as Node | undefined)?.url) || null })),
      excerpt: plainExcerpt(s(p.description)),
    };
  }
  if (ref.type === "collection") {
    const d = await client.request<{ collectionByIdentifier?: Node | null }>(COLLECTION, { handle: ref.handle });
    const c = d.collectionByIdentifier;
    if (!c) return null;
    const seo = (c.seo ?? {}) as Node;
    const img = c.image as Node | null | undefined;
    return {
      type: "collection",
      id: s(c.id),
      handle: s(c.handle),
      title: s(c.title),
      seoTitle: s(seo.title),
      seoDescription: s(seo.description),
      images: img && s(img.id) ? [{ id: s(img.id), kind: "collection_image", alt: s(img.altText), url: s(img.url) || null }] : [],
      excerpt: plainExcerpt(s(c.description)),
    };
  }
  if (ref.type === "page") {
    const d = await client.request<{ pages?: { nodes?: Node[] } }>(PAGE, { query: handleQuery(ref.handle) });
    const p = (d.pages?.nodes ?? []).find((n) => s(n.handle) === ref.handle);
    if (!p) return null;
    return {
      type: "page",
      id: s(p.id),
      handle: s(p.handle),
      title: s(p.title),
      seoTitle: s((p.titleTag as Node | null)?.value),
      seoDescription: s((p.descriptionTag as Node | null)?.value),
      images: [],
      excerpt: plainExcerpt(s(p.body)),
    };
  }
  const d = await client.request<{ articles?: { nodes?: Node[] } }>(ARTICLE, { query: handleQuery(ref.handle) });
  const a = (d.articles?.nodes ?? []).find((n) => s(n.handle) === ref.handle && s((n.blog as Node | null)?.handle) === ref.blog);
  if (!a) return null;
  const img = a.image as Node | null | undefined;
  return {
    type: "article",
    id: s(a.id),
    handle: s(a.handle),
    title: s(a.title),
    seoTitle: s((a.titleTag as Node | null)?.value),
    seoDescription: s((a.descriptionTag as Node | null)?.value),
    // The article image has no id of its own: it is addressed through the article.
    images: img && s(img.url) ? [{ id: `${s(a.id)}#image`, kind: "article_image", alt: s(img.altText), url: s(img.url) }] : [],
    excerpt: plainExcerpt(s(a.body)),
  };
}

/** The live value of one field ("" when not set). Null when the image is gone. */
export function currentValue(t: LiveTarget, field: FixField, imageId?: string | null): string | null {
  if (field === "seo_title") return t.seoTitle;
  if (field === "seo_description") return t.seoDescription;
  const img = t.images.find((i) => i.id === imageId);
  return img ? img.alt : null;
}

// ---------------------------------------------------------------- writes

const PRODUCT_UPDATE = /* GraphQL */ `
  mutation SeoFixProductUpdate($product: ProductUpdateInput!) {
    productUpdate(product: $product) { product { id } userErrors { field message } }
  }
`;
const COLLECTION_UPDATE = /* GraphQL */ `
  mutation SeoFixCollectionUpdate($collection: CollectionUpdateInput!) {
    collectionUpdate(collection: $collection) { collection { id } userErrors { field message } }
  }
`;
const PAGE_UPDATE = /* GraphQL */ `
  mutation SeoFixPageUpdate($id: ID!, $page: PageUpdateInput!) {
    pageUpdate(id: $id, page: $page) { page { id } userErrors { field message } }
  }
`;
const ARTICLE_UPDATE = /* GraphQL */ `
  mutation SeoFixArticleUpdate($id: ID!, $article: ArticleUpdateInput!) {
    articleUpdate(id: $id, article: $article) { article { id } userErrors { field message } }
  }
`;
const FILE_UPDATE = /* GraphQL */ `
  mutation SeoFixFileUpdate($files: [FileUpdateInput!]!) {
    fileUpdate(files: $files) { files { id alt } userErrors { field message } }
  }
`;
const METAFIELDS_DELETE = /* GraphQL */ `
  mutation SeoFixMetafieldsDelete($metafields: [MetafieldIdentifierInput!]!) {
    metafieldsDelete(metafields: $metafields) { deletedMetafields { key namespace ownerId } userErrors { field message } }
  }
`;

export type WriteResult = { ok: true } | { ok: false; error: string };

type Payload = { userErrors?: { field?: string[] | null; message?: string }[] | null } | null | undefined;

/** Shopify's userErrors as one plain sentence (their messages are about the value, never secrets). */
export function userErrorText(p: Payload): string | null {
  const errs = (p?.userErrors ?? []).map((e) => String(e.message ?? "").trim()).filter(Boolean);
  if (!errs.length) return null;
  return `Shopify didn't accept the change: ${errs.slice(0, 3).join("; ").slice(0, 400)}`;
}

const META_KEY: Record<"seo_title" | "seo_description", string> = { seo_title: "title_tag", seo_description: "description_tag" };

/**
 * Writes one field. An empty SEO title or description is cleared (its global metafield is deleted) so Shopify
 * falls back to its default, the same as clearing the box in the admin.
 */
export async function writeField(client: AdminClient, t: LiveTarget, field: FixField, value: string, imageId?: string | null): Promise<WriteResult> {
  const done = (p: Payload): WriteResult => {
    const err = userErrorText(p);
    return err ? { ok: false, error: err } : { ok: true };
  };
  if (field === "image_alt") {
    const img = t.images.find((i) => i.id === imageId);
    if (!img) return { ok: false, error: "That image is no longer on this page in Shopify." };
    if (img.kind === "media") {
      const d = await client.request<{ fileUpdate?: Payload }>(FILE_UPDATE, { files: [{ id: img.id, alt: value }] });
      return done(d.fileUpdate);
    }
    if (img.kind === "collection_image") {
      const d = await client.request<{ collectionUpdate?: Payload }>(COLLECTION_UPDATE, { collection: { id: t.id, image: { id: img.id, altText: value } } });
      return done(d.collectionUpdate);
    }
    const d = await client.request<{ articleUpdate?: Payload }>(ARTICLE_UPDATE, { id: t.id, article: { image: { altText: value, url: img.url } } });
    return done(d.articleUpdate);
  }
  const key = META_KEY[field];
  if (!value) {
    const d = await client.request<{ metafieldsDelete?: Payload }>(METAFIELDS_DELETE, { metafields: [{ ownerId: t.id, namespace: "global", key }] });
    return done(d.metafieldsDelete);
  }
  const seoKey = field === "seo_title" ? "title" : "description";
  if (t.type === "product") {
    const d = await client.request<{ productUpdate?: Payload }>(PRODUCT_UPDATE, { product: { id: t.id, seo: { [seoKey]: value } } });
    return done(d.productUpdate);
  }
  if (t.type === "collection") {
    const d = await client.request<{ collectionUpdate?: Payload }>(COLLECTION_UPDATE, { collection: { id: t.id, seo: { [seoKey]: value } } });
    return done(d.collectionUpdate);
  }
  const metafields = [{ namespace: "global", key, type: "single_line_text_field", value }];
  if (t.type === "page") {
    const d = await client.request<{ pageUpdate?: Payload }>(PAGE_UPDATE, { id: t.id, page: { metafields } });
    return done(d.pageUpdate);
  }
  const d = await client.request<{ articleUpdate?: Payload }>(ARTICLE_UPDATE, { id: t.id, article: { metafields } });
  return done(d.articleUpdate);
}

/** A failure talking to Shopify as a sentence for the page. */
export function shopifyFailureText(e: unknown): string {
  if (e instanceof ShopifyDenied) return e.message;
  if (e instanceof SourceError) return e.message;
  return "Shopify didn't answer. Try again in a minute.";
}
