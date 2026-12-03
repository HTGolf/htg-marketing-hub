import { describe, expect, it } from "vitest";
import { isAllowedImageUrl, matchesFilter, matchesSearch, parseProduct, pickImages, priceLabel, productLineFor, type RawProduct } from "./model";

const raw = (over: Partial<RawProduct> = {}): RawProduct => ({
  id: "gid://shopify/Product/1",
  title: "Wedge Set",
  handle: "wedge-set",
  status: "ACTIVE",
  productType: "Wedge",
  tags: ["wedge", 3 as unknown as string],
  onlineStoreUrl: "https://harrytaylorgolf.com/products/wedge-set",
  description: "All three   wedges.",
  priceRangeV2: { minVariantPrice: { amount: "497.0", currencyCode: "USD" }, maxVariantPrice: { amount: "497.0", currencyCode: "USD" } },
  compareAtPriceRange: { maxVariantCompareAtPrice: { amount: "537.0", currencyCode: "USD" } },
  media: {
    nodes: [
      { id: "gid://shopify/MediaImage/1", image: { url: "https://cdn.shopify.com/a_2048x.jpg", thumb: "https://cdn.shopify.com/a_600x.jpg", altText: "Three wedges", width: 2048, height: 1143 } },
      {},
      { id: "gid://shopify/MediaImage/2", image: { url: "javascript:alert(1)" } },
      { id: "gid://shopify/MediaImage/3", image: { url: "https://cdn.shopify.com/b.jpg", altText: null } },
    ],
  },
  ...over,
});

describe("parseProduct", () => {
  it("keeps image media, prices, the sale price and the link", () => {
    const p = parseProduct(raw())!;
    expect(p.images.map((i) => i.id)).toEqual(["gid://shopify/MediaImage/1", "gid://shopify/MediaImage/3"]);
    expect(p.images[1].thumb).toBe("https://cdn.shopify.com/b.jpg");
    expect(p.tags).toEqual(["wedge"]);
    expect(p.description).toBe("All three wedges.");
    expect(p.compareAt).toBe(537);
    expect(p.url).toBe("https://harrytaylorgolf.com/products/wedge-set");
  });
  it("ignores a compare-at price that isn't above the price, and odd ids", () => {
    expect(parseProduct(raw({ compareAtPriceRange: { maxVariantCompareAtPrice: { amount: "100" } } }))!.compareAt).toBeNull();
    expect(parseProduct(raw({ id: "gid://shopify/Collection/1" }))).toBeNull();
    expect(parseProduct(raw({ status: "WEIRD" }))!.status).toBe("DRAFT");
  });
});

describe("display helpers", () => {
  it("formats prices and ranges", () => {
    expect(priceLabel({ minPrice: 179, maxPrice: 179, currency: "USD" })).toBe("$179");
    expect(priceLabel({ minPrice: 29.95, maxPrice: 39.95, currency: "USD" })).toBe("$29.95 – $39.95");
    expect(priceLabel({ minPrice: 0, maxPrice: 0, currency: "USD" })).toBe("Free");
    expect(priceLabel({ minPrice: null, maxPrice: null, currency: "USD" })).toBe("");
  });
  it("filters and searches", () => {
    expect(matchesFilter({ status: "UNLISTED" }, "live")).toBe(true);
    expect(matchesFilter({ status: "DRAFT" }, "live")).toBe(false);
    expect(matchesSearch({ title: "HTG Sand Wedge 56°", productType: "Wedge", tags: [] }, "sand wedge")).toBe(true);
    expect(matchesSearch({ title: "Trucker Hat", productType: "", tags: [] }, "wedge")).toBe(false);
  });
  it("maps products to the hub's product lines", () => {
    expect(productLineFor({ title: "Wedge Set", productType: "Wedge", tags: [] })).toBe("Wedges");
    expect(productLineFor({ title: "Pro Tour 56° Sand Wedge — Junior", productType: "Wedge", tags: ["junior"] })).toBe("Junior Sets");
    expect(productLineFor({ title: "HT University All-Access", productType: "Membership", tags: [] })).toBe("HT University");
    expect(productLineFor({ title: "Magnetic Golf Towel", productType: "", tags: [] })).toBe("Gloves and Accessories");
    expect(productLineFor({ title: "Shipping Protection", productType: "Service", tags: [] })).toBe("Brand");
  });
});

describe("downloads", () => {
  it("allows only Shopify's CDN over https (and the mock API host when set)", () => {
    expect(isAllowedImageUrl("https://cdn.shopify.com/s/files/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("http://cdn.shopify.com/s/files/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://cdn.shopify.com.evil.test/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://user:pw@cdn.shopify.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("http://169.254.169.254/latest")).toBe(false);
    expect(isAllowedImageUrl("http://127.0.0.1:9999/cdn/a.png", "http://127.0.0.1:9999")).toBe(true);
    expect(isAllowedImageUrl("http://127.0.0.1:9998/cdn/a.png", "http://127.0.0.1:9999")).toBe(false);
  });
  it("picks only the product's own photos, in its order", () => {
    const p = parseProduct(raw())!;
    expect(pickImages(p, ["gid://shopify/MediaImage/3", "gid://shopify/MediaImage/999"], 10).map((i) => i.id)).toEqual(["gid://shopify/MediaImage/3"]);
    expect(pickImages(p, [], 1).map((i) => i.id)).toEqual(["gid://shopify/MediaImage/1"]);
  });
});
