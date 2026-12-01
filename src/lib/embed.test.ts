import { describe, expect, it } from "vitest";
import { EMBED_AUTH_COOKIE_OPTIONS, authCookieOptions, frameAncestors, isCrossOrigin, isEmbeddedRequest } from "./embed";

const params = (q: string) => new URLSearchParams(q);

describe("isEmbeddedRequest", () => {
  it("detects the marker, a framed document and Shopify's params", () => {
    expect(isEmbeddedRequest({ marker: "1", secFetchDest: "empty", params: params("") })).toBe(true);
    expect(isEmbeddedRequest({ marker: undefined, secFetchDest: "iframe", params: params("") })).toBe(true);
    expect(isEmbeddedRequest({ marker: undefined, secFetchDest: null, params: params("embedded=1") })).toBe(true);
    expect(isEmbeddedRequest({ marker: undefined, secFetchDest: null, params: params("shop=x.myshopify.com&host=abc") })).toBe(true);
  });
  it("is not embedded at top level", () => {
    expect(isEmbeddedRequest({ marker: undefined, secFetchDest: "document", params: params("range=7d") })).toBe(false);
    expect(isEmbeddedRequest({ marker: undefined, secFetchDest: null, params: params("shop=x") })).toBe(false);
  });
});

describe("authCookieOptions", () => {
  it("is SameSite=None; Secure; Partitioned only when embedded", () => {
    expect(authCookieOptions(true)).toEqual(EMBED_AUTH_COOKIE_OPTIONS);
    expect(EMBED_AUTH_COOKIE_OPTIONS).toEqual({ sameSite: "none", secure: true, partitioned: true });
    expect(authCookieOptions(false)).toBeUndefined();
  });
});

describe("frameAncestors", () => {
  it("allows self, the Shopify admin and the store's own host", () => {
    expect(frameAncestors("https://HTGolf.myshopify.com/")).toBe("frame-ancestors 'self' https://admin.shopify.com https://htgolf.myshopify.com");
    expect(frameAncestors("htgolf")).toBe("frame-ancestors 'self' https://admin.shopify.com https://htgolf.myshopify.com");
  });
  it("without a store, only self and the admin", () => {
    expect(frameAncestors(undefined)).toBe("frame-ancestors 'self' https://admin.shopify.com");
    expect(frameAncestors("")).toBe("frame-ancestors 'self' https://admin.shopify.com");
  });
  it("adds only well-formed extra origins", () => {
    expect(frameAncestors(undefined, "http://localhost:4000 javascript:alert(1) *")).toBe(
      "frame-ancestors 'self' https://admin.shopify.com http://localhost:4000",
    );
  });
});

describe("isCrossOrigin", () => {
  it("rejects a state change from another site", () => {
    expect(isCrossOrigin("POST", "https://evil.example", "hub.example")).toBe(true);
    expect(isCrossOrigin("DELETE", "null", "hub.example")).toBe(true);
    expect(isCrossOrigin("PATCH", "not a url", "hub.example")).toBe(true);
  });
  it("allows same origin, no Origin header, and reads", () => {
    expect(isCrossOrigin("POST", "https://hub.example", "hub.example")).toBe(false);
    expect(isCrossOrigin("POST", "http://127.0.0.1:3000", "127.0.0.1:3000")).toBe(false);
    expect(isCrossOrigin("POST", null, "hub.example")).toBe(false);
    expect(isCrossOrigin("GET", "https://evil.example", "hub.example")).toBe(false);
  });
});
