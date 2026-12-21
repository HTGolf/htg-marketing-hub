"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BoxIcon, ExternalIcon, ImageIcon, SearchIcon, SparkIcon } from "@/components/ui/icons";
import {
  FILTER_LABEL,
  PRODUCT_FILTERS,
  STATUS_LABEL,
  formatPrice,
  matchesFilter,
  matchesSearch,
  priceLabel,
  type Product,
  type ProductFilter,
} from "@/lib/products/model";
import { CreateAdsDialog } from "./create-ads-dialog";

/** The product grid: filter by status, search by name, and "Create ads" on each card. */
export function ProductBrowser({ products, aiConfigured, imagesConfigured }: { products: Product[]; aiConfigured: boolean; imagesConfigured: boolean }) {
  const [filter, setFilter] = useState<ProductFilter>("live");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const counts = useMemo(() => Object.fromEntries(PRODUCT_FILTERS.map((f) => [f, products.filter((p) => matchesFilter(p, f)).length])) as Record<ProductFilter, number>, [products]);
  const shown = products.filter((p) => matchesFilter(p, filter) && matchesSearch(p, query));
  const open = products.find((p) => p.id === openId) ?? null;

  return (
    <div>
      <div className="card mb-6 flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <ul className="chip-rail" aria-label="Filter by status">
          {PRODUCT_FILTERS.map((f) => (
            <li key={f}>
              <button type="button" className="filter-chip" aria-current={filter === f ? "true" : undefined} onClick={() => setFilter(f)} data-testid={`products-filter-${f}`}>
                {FILTER_LABEL[f]}
                <span className="text-muted tabular-nums">{counts[f]}</span>
              </button>
            </li>
          ))}
        </ul>
        <label className="relative block sm:w-72">
          <span className="sr-only">Search products</span>
          <SearchIcon size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input type="search" className="field pl-9" placeholder="Search products" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="products-search" />
        </label>
      </div>

      {shown.length ? (
        <ul id="products-grid" className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid="products-grid">
          {shown.map((p) => (
            <ProductCard key={p.id} product={p} onCreate={() => setOpenId(p.id)} />
          ))}
        </ul>
      ) : (
        <div className="empty-state">
          <span className="empty-icon">
            <BoxIcon size={22} />
          </span>
          <p className="empty-title">{products.length ? "No products match" : "No products in the store yet"}</p>
          <p className="empty-text">{products.length ? "Try another filter or search." : "Products you add in Shopify show up here."}</p>
        </div>
      )}

      {open ? (
        <CreateAdsDialog key={open.id} product={open} aiConfigured={aiConfigured} imagesConfigured={imagesConfigured} onClose={() => setOpenId(null)} />
      ) : null}
    </div>
  );
}

function ProductCard({ product: p, onCreate }: { product: Product; onCreate: () => void }) {
  const cover = p.images[0];
  const price = priceLabel(p);
  const live = p.status === "ACTIVE" || p.status === "UNLISTED";
  return (
    <li className="card flex flex-col overflow-hidden" data-testid="product-card" data-handle={p.handle}>
      <div className="relative aspect-square overflow-hidden border-b border-line bg-white">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover.thumb} alt={cover.alt || p.title} loading="lazy" className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-sunken text-[0.8125rem] text-muted">
            <ImageIcon size={22} />
            No photos in Shopify
          </div>
        )}
        <span className="absolute top-2.5 left-2.5 flex gap-1.5">
          {p.status !== "ACTIVE" ? (
            <span className="chip" data-tone={p.status === "ARCHIVED" ? "neutral" : "warn"}>
              {STATUS_LABEL[p.status]}
            </span>
          ) : null}
          {p.compareAt != null ? (
            <span className="chip" data-tone="brand">
              Sale
            </span>
          ) : null}
        </span>
        {p.images.length > 1 ? (
          <span className="chip absolute right-2.5 bottom-2.5 bg-[rgb(0_0_0/0.6)] text-white" title={`${p.images.length} photos`}>
            <ImageIcon size={12} />
            {p.images.length}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[0.96875rem] leading-snug font-semibold text-fg">{p.title}</h2>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-[0.875rem] tabular-nums">
            <span className="font-semibold text-fg">{price || "No price"}</span>
            {p.compareAt != null ? <s className="text-muted">{formatPrice(p.compareAt, p.currency)}</s> : null}
            {p.productType ? <span className="text-muted">· {p.productType}</span> : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-primary flex-1" onClick={onCreate} data-testid="product-create-ads">
            <SparkIcon size={15} />
            Create ads
          </button>
          {p.url && live ? (
            <Link className="btn-secondary px-3" href={`/email?product=${encodeURIComponent(p.id)}`} aria-label={`Create email for ${p.title}`}>Email</Link>
          ) : null}
          {p.url && live ? (
            <a href={p.url} target="_blank" rel="noopener noreferrer" className="btn-ghost btn-icon" aria-label={`Open ${p.title} on the website`} title="Open on the website">
              <ExternalIcon size={16} />
            </a>
          ) : null}
        </div>
      </div>
    </li>
  );
}
