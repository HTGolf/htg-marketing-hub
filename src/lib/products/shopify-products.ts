/**
 * Reading the product catalogue from Shopify (Admin GraphQL, read_products) and downloading product photos from
 * Shopify's CDN. Server only. Verified against the store's Admin API: products(sortKey: TITLE), product(id),
 * priceRangeV2, compareAtPriceRange, onlineStoreUrl, media { ... on MediaImage { image { url(transform) } } }.
 */
import sharp from "sharp";
import { graphql, ShopifyAccessDenied } from "@/lib/metrics/shopify";
import { readShopifyConfig } from "@/lib/metrics/shopify-parse";
import { SourceError } from "@/lib/metrics/source-error";
import { isAllowedImageUrl, parseProduct, type Product, type ProductImage, type RawProduct } from "./model";

const PRODUCT_FIELDS = /* GraphQL */ `
  id title handle status productType tags onlineStoreUrl
  description(truncateAt: 1500)
  priceRangeV2 { minVariantPrice { amount currencyCode } maxVariantPrice { amount currencyCode } }
  compareAtPriceRange { maxVariantCompareAtPrice { amount currencyCode } }
  media(first: 20) {
    nodes {
      ... on MediaImage {
        id
        image {
          url(transform: { maxWidth: 2048, preferredContentType: JPG })
          thumb: url(transform: { maxWidth: 600 })
          altText width height
        }
      }
    }
  }
`;

const LIST = /* GraphQL */ `
  query HubProducts($after: String) {
    products(first: 100, after: $after, sortKey: TITLE) {
      nodes { ${PRODUCT_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const ONE = /* GraphQL */ `
  query HubProduct($id: ID!) {
    product(id: $id) { ${PRODUCT_FIELDS} }
  }
`;

/** 5 pages of 100: far more than this store has; the page says when it stopped early. */
const MAX_PAGES = 5;
const CACHE_MS = 60_000;

export const PRODUCTS_PERMISSION_MESSAGE =
  "Shopify refused to list products: the app needs the read_products permission. In the Shopify Dev Dashboard, add read_products to the app's scopes, release a new version, and approve it in the store.";

export type ProductList =
  | { status: "not_connected"; missing: string[] }
  | { status: "error"; message: string }
  | { status: "ok"; products: Product[]; capped: boolean; fetchedAt: string };

let cache: { key: string; at: number; value: Extract<ProductList, { status: "ok" }> } | null = null;

/** Every product, alphabetical. Kept for a minute per server instance; `fresh` skips that. */
export async function listProducts(opts: { fresh?: boolean } = {}): Promise<ProductList> {
  const cfg = readShopifyConfig();
  if (!cfg.ok) return { status: "not_connected", missing: cfg.missing };
  const key = `${cfg.baseUrl}|${cfg.auth.kind === "client" ? cfg.auth.clientId : "token"}`;
  if (!opts.fresh && cache && cache.key === key && Date.now() - cache.at < CACHE_MS) return cache.value;
  try {
    const products: Product[] = [];
    let after: string | null = null;
    let capped = false;
    for (let page = 0; page < MAX_PAGES; page++) {
      const data: { products?: { nodes?: RawProduct[]; pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } } } = await graphql(
        cfg.baseUrl,
        cfg.auth,
        LIST,
        { after },
      );
      for (const raw of data.products?.nodes ?? []) {
        const p = parseProduct(raw);
        if (p) products.push(p);
      }
      const info = data.products?.pageInfo;
      if (!info?.hasNextPage || !info.endCursor) break;
      after = info.endCursor;
      if (page === MAX_PAGES - 1) capped = true;
    }
    const value = { status: "ok" as const, products, capped, fetchedAt: new Date().toISOString() };
    cache = { key, at: Date.now(), value };
    return value;
  } catch (e) {
    if (e instanceof ShopifyAccessDenied) return { status: "error", message: PRODUCTS_PERMISSION_MESSAGE };
    return { status: "error", message: e instanceof SourceError ? e.message : "Shopify products are unavailable right now." };
  }
}

/** One product, read live (never from the page's cache), or null when Shopify has no such product. */
export async function getProduct(id: string): Promise<Product | null> {
  const cfg = readShopifyConfig();
  if (!cfg.ok) throw new SourceError("Shopify isn't connected.");
  if (!/^gid:\/\/shopify\/Product\/\d+$/.test(id)) return null;
  try {
    const data = await graphql<{ product?: RawProduct | null }>(cfg.baseUrl, cfg.auth, ONE, { id });
    return parseProduct(data.product);
  } catch (e) {
    if (e instanceof ShopifyAccessDenied) throw new SourceError(PRODUCTS_PERMISSION_MESSAGE);
    throw e;
  }
}

const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 20_000;

/**
 * Downloads one product photo from Shopify's CDN and re-encodes it as a JPEG (white behind transparent parts),
 * at most 2048 px on the long edge, so it fits every bucket's size and type limits. Null when it can't be read.
 */
export async function downloadProductImage(img: ProductImage): Promise<{ bytes: Buffer; width: number; height: number } | null> {
  const cfg = readShopifyConfig();
  const apiBase = cfg.ok && process.env.SHOPIFY_API_BASE_URL?.trim() ? cfg.baseUrl : null;
  if (!isAllowedImageUrl(img.url, apiBase)) return null;
  let res: Response;
  try {
    res = await fetch(img.url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_DOWNLOAD_BYTES) return null;
  const raw = new Uint8Array(await res.arrayBuffer());
  if (!raw.length || raw.length > MAX_DOWNLOAD_BYTES) return null;
  try {
    const out = await sharp(raw, { failOn: "error", limitInputPixels: 80_000_000, autoOrient: true })
      .resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { bytes: out.data, width: out.info.width, height: out.info.height };
  } catch {
    return null;
  }
}
