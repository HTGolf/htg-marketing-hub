/**
 * The Products page's view of the Shopify catalogue: parsing the Admin GraphQL answer, prices, statuses, which hub
 * product line a product belongs to, and which image addresses the server may download. Pure, so it is unit tested.
 */
import type { ProductLine } from "@/lib/constants";

export const PRODUCT_STATUSES = ["ACTIVE", "UNLISTED", "DRAFT", "ARCHIVED"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/** Photos per product kept for the page and the ad tools. */
export const MAX_PRODUCT_IMAGES = 20;
/** Photos one "Create ads" action may copy (an Instagram post holds 10; an item holds 12 references). */
export const MAX_AD_PHOTOS = 10;
export const MAX_ITEM_AD_PHOTOS = 6;

export interface ProductImage {
  /** gid://shopify/MediaImage/… */
  id: string;
  /** Up to 2048 px wide, as JPEG: what is copied into posts and items. */
  url: string;
  /** Up to 600 px wide, for the page. */
  thumb: string;
  alt: string;
  width: number | null;
  height: number | null;
}

export interface Product {
  /** gid://shopify/Product/… */
  id: string;
  title: string;
  handle: string;
  status: ProductStatus;
  productType: string;
  tags: string[];
  /** The live product page, or null when it isn't on the online store. */
  url: string | null;
  description: string;
  currency: string;
  minPrice: number | null;
  maxPrice: number | null;
  /** The highest "compare at" price when it is above the price (a sale). */
  compareAt: number | null;
  images: ProductImage[];
}

// ---------------------------------------------------------------- parsing

interface Money {
  amount?: string | number | null;
  currencyCode?: string | null;
}
interface RawImage {
  url?: string | null;
  thumb?: string | null;
  altText?: string | null;
  width?: number | null;
  height?: number | null;
}
export interface RawProduct {
  id?: string | null;
  title?: string | null;
  handle?: string | null;
  status?: string | null;
  productType?: string | null;
  tags?: unknown;
  onlineStoreUrl?: string | null;
  description?: string | null;
  priceRangeV2?: { minVariantPrice?: Money | null; maxVariantPrice?: Money | null } | null;
  compareAtPriceRange?: { maxVariantCompareAtPrice?: Money | null } | null;
  media?: { nodes?: ({ id?: string | null; image?: RawImage | null } | null)[] | null } | null;
}

const num = (m: Money | null | undefined): number | null => {
  const n = Number(m?.amount);
  return m?.amount != null && Number.isFinite(n) ? n : null;
};

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function parseProduct(raw: RawProduct | null | undefined): Product | null {
  if (!raw?.id || !/^gid:\/\/shopify\/Product\/\d+$/.test(raw.id) || !raw.title) return null;
  const status = (PRODUCT_STATUSES as readonly string[]).includes(raw.status ?? "") ? (raw.status as ProductStatus) : "DRAFT";
  const min = num(raw.priceRangeV2?.minVariantPrice);
  const max = num(raw.priceRangeV2?.maxVariantPrice);
  const compare = num(raw.compareAtPriceRange?.maxVariantCompareAtPrice);
  const images: ProductImage[] = [];
  for (const node of raw.media?.nodes ?? []) {
    // Videos and 3D models come back as empty objects: only MediaImage nodes carry an image.
    const img = node?.image;
    if (!node?.id || !img?.url || !isHttpUrl(img.url)) continue;
    images.push({
      id: node.id,
      url: img.url,
      thumb: img.thumb && isHttpUrl(img.thumb) ? img.thumb : img.url,
      alt: clean(img.altText, 300),
      width: typeof img.width === "number" ? img.width : null,
      height: typeof img.height === "number" ? img.height : null,
    });
    if (images.length >= MAX_PRODUCT_IMAGES) break;
  }
  return {
    id: raw.id,
    title: clean(raw.title, 200),
    handle: clean(raw.handle, 200),
    status,
    productType: clean(raw.productType, 80),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === "string").slice(0, 30) : [],
    url: raw.onlineStoreUrl && isHttpUrl(raw.onlineStoreUrl) ? raw.onlineStoreUrl : null,
    description: clean(raw.description, 1500),
    currency: raw.priceRangeV2?.minVariantPrice?.currencyCode || "USD",
    minPrice: min,
    maxPrice: max ?? min,
    compareAt: compare != null && max != null && compare > max ? compare : null,
    images,
  };
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- display

export function formatPrice(amount: number, currency = "USD"): string {
  const whole = Number.isInteger(amount);
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${amount.toFixed(whole ? 0 : 2)} ${currency}`;
  }
}

/** "$179", "$29.95 – $39.95", "Free", or "" without a price. */
export function priceLabel(p: Pick<Product, "minPrice" | "maxPrice" | "currency">): string {
  if (p.minPrice == null) return "";
  const max = p.maxPrice ?? p.minPrice;
  if (max === 0) return "Free";
  if (max === p.minPrice) return formatPrice(p.minPrice, p.currency);
  return `${formatPrice(p.minPrice, p.currency)} – ${formatPrice(max, p.currency)}`;
}

export const STATUS_LABEL: Record<ProductStatus, string> = {
  ACTIVE: "On the store",
  UNLISTED: "Unlisted",
  DRAFT: "Draft",
  ARCHIVED: "Archived",
};

/** Filters on the page. "live" is what a customer can buy: active, or unlisted with a link. */
export const PRODUCT_FILTERS = ["live", "draft", "archived", "all"] as const;
export type ProductFilter = (typeof PRODUCT_FILTERS)[number];
export const FILTER_LABEL: Record<ProductFilter, string> = { live: "On the store", draft: "Drafts", archived: "Archived", all: "All" };

export function matchesFilter(p: Pick<Product, "status">, f: ProductFilter): boolean {
  if (f === "all") return true;
  if (f === "live") return p.status === "ACTIVE" || p.status === "UNLISTED";
  if (f === "draft") return p.status === "DRAFT";
  return p.status === "ARCHIVED";
}

export function matchesSearch(p: Pick<Product, "title" | "productType" | "tags">, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${p.title} ${p.productType} ${p.tags.join(" ")}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** The hub's product line for a Shopify product, so a new item lands in the right filter. */
export function productLineFor(p: Pick<Product, "title" | "productType" | "tags">): ProductLine {
  const hay = `${p.title} ${p.productType} ${p.tags.join(" ")}`.toLowerCase();
  if (/\bjunior\b/.test(hay)) return "Junior Sets";
  if (/\bwedge/.test(hay)) return "Wedges";
  if (/ht university|\bhtu\b|membership|ht-university/.test(hay)) return "HT University";
  if (/glove|accessor|divot|marker|towel|ball|hat|headcover|cap\b|visor|polo|apparel|headwear/.test(hay)) return "Gloves and Accessories";
  return "Brand";
}

// ---------------------------------------------------------------- downloads

/**
 * True when the server may download this image: Shopify's CDN over https, or (for the end-to-end mocks only) the
 * configured Admin API host. Every URL comes from Shopify's own answer for that product, never from the browser.
 */
export function isAllowedImageUrl(url: string, apiBaseUrl?: string | null): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol === "https:" && (u.hostname === "cdn.shopify.com" || u.hostname.endsWith(".cdn.shopify.com"))) return true;
  if (!apiBaseUrl) return false;
  try {
    const base = new URL(apiBaseUrl);
    return u.origin === base.origin;
  } catch {
    return false;
  }
}

/** Picked photo ids that belong to the product, in the product's order, at most `max`. */
export function pickImages(p: Pick<Product, "images">, ids: string[] | null | undefined, max: number): ProductImage[] {
  const want = new Set(ids ?? []);
  const chosen = want.size ? p.images.filter((i) => want.has(i.id)) : p.images;
  return chosen.slice(0, max);
}
