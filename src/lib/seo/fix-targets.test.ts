import { describe, expect, it } from "vitest";
import { lengthGuide, cleanValue, charCount } from "./fix-length";
import { canFixField, canWrite, missingFixScopes, resourceForUrl, scopesFor } from "./fix-targets";

const O = "https://shop.example.com";

describe("resourceForUrl", () => {
  it("maps products, collections, pages and blog articles by handle", () => {
    expect(resourceForUrl(`${O}/products/tour-wedge`, O)).toEqual({ type: "product", handle: "tour-wedge" });
    expect(resourceForUrl(`${O}/products/tour-wedge/`, O)).toEqual({ type: "product", handle: "tour-wedge" });
    expect(resourceForUrl(`${O}/products/Tour-Wedge?variant=1#x`, O)).toEqual({ type: "product", handle: "tour-wedge" });
    expect(resourceForUrl(`${O}/collections/wedges/products/tour-wedge`, O)).toEqual({ type: "product", handle: "tour-wedge" });
    expect(resourceForUrl(`${O}/collections/wedges`, O)).toEqual({ type: "collection", handle: "wedges" });
    expect(resourceForUrl(`${O}/pages/about`, O)).toEqual({ type: "page", handle: "about" });
    expect(resourceForUrl(`${O}/blogs/news/new-wedge-launch`, O)).toEqual({ type: "article", handle: "new-wedge-launch", blog: "news" });
    expect(resourceForUrl(`${O}/en-us/products/junior-set`, O)).toEqual({ type: "product", handle: "junior-set" });
  });

  it("leaves home, search, policies, listings and theme pages unmapped", () => {
    for (const p of [
      "/",
      "/search?q=wedge",
      "/cart",
      "/policies/refund-policy",
      "/collections/all",
      "/collections/vendors",
      "/collections",
      "/blogs/news",
      "/blogs/news/tagged/wedges",
      "/products",
      "/products/a/b",
      "/pages/about/more",
      "/account/login",
      "/password",
      "/products/%E0%A4%A",
      "/products/bad handle",
    ]) {
      expect(resourceForUrl(`${O}${p}`, O), p).toBeNull();
    }
  });

  it("never maps another origin or a malformed address", () => {
    expect(resourceForUrl("https://evil.example.net/products/tour-wedge", O)).toBeNull();
    expect(resourceForUrl("http://shop.example.com/products/tour-wedge", O)).toBeNull();
    expect(resourceForUrl("not a url", O)).toBeNull();
  });
});

describe("fixable fields and scopes", () => {
  it("pages have no image field", () => {
    expect(canFixField("page", "image_alt")).toBe(false);
    expect(canFixField("page", "seo_title")).toBe(true);
    expect(canFixField("article", "image_alt")).toBe(true);
  });

  it("names the documented write scope for each change", () => {
    expect(scopesFor("product", "seo_title")).toEqual(["write_products"]);
    expect(scopesFor("collection", "image_alt")).toEqual(["write_products"]);
    expect(scopesFor("product", "image_alt")).toEqual(["write_files", "write_themes"]);
    expect(scopesFor("page", "seo_description")).toEqual(["write_content", "write_online_store_pages"]);
    expect(scopesFor("article", "image_alt")).toEqual(["write_content", "write_online_store_pages"]);
  });

  it("lists exactly the scopes to add", () => {
    expect(missingFixScopes(["read_reports", "read_orders"])).toEqual(["write_products", "write_content", "write_files"]);
    expect(missingFixScopes(["write_products"])).toEqual(["write_content", "write_files"]);
    expect(missingFixScopes(["write_products", "write_online_store_pages", "write_themes"])).toEqual([]);
    expect(missingFixScopes(["write_products", "write_content", "write_files"])).toEqual([]);
  });

  it("never allows a write without the scope or with unknown scopes", () => {
    expect(canWrite(null, "product", "seo_title")).toBe(false);
    expect(canWrite(["read_products"], "product", "seo_title")).toBe(false);
    expect(canWrite(["write_products"], "product", "image_alt")).toBe(false);
    expect(canWrite(["write_files"], "product", "image_alt")).toBe(true);
  });
});

describe("length guidance", () => {
  const t = (n: number) => "x".repeat(n);
  it("titles aim for 50 to 60 characters", () => {
    expect(lengthGuide("seo_title", "").status).toBe("empty");
    expect(lengthGuide("seo_title", t(30)).status).toBe("short");
    expect(lengthGuide("seo_title", t(50)).status).toBe("good");
    expect(lengthGuide("seo_title", t(60)).status).toBe("good");
    expect(lengthGuide("seo_title", t(61))).toMatchObject({ status: "long", count: 61 });
    expect(lengthGuide("seo_title", t(256)).status).toBe("too_long");
  });
  it("descriptions aim for 120 to 160 characters", () => {
    expect(lengthGuide("seo_description", t(119)).status).toBe("short");
    expect(lengthGuide("seo_description", t(120)).status).toBe("good");
    expect(lengthGuide("seo_description", t(160)).status).toBe("good");
    expect(lengthGuide("seo_description", t(161)).message).toMatch(/cut off/);
  });
  it("alt text is short and plain", () => {
    expect(lengthGuide("image_alt", "Sole").status).toBe("short");
    expect(lengthGuide("image_alt", "Tour Wedge sole, heel view").status).toBe("good");
    expect(lengthGuide("image_alt", t(126)).status).toBe("long");
  });
  it("counts characters as people do and trims", () => {
    expect(charCount("  56° wedge ⛳  ")).toBe(11);
    expect(cleanValue("  a \n b\t c ")).toBe("a b c");
  });
});
