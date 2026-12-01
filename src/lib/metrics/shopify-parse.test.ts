import { describe, expect, it } from "vitest";
import { resolveRange } from "./range";
import {
  abandonedSearch,
  buildShopDays,
  normalizeShopDomain,
  readShopifyConfig,
  salesQuery,
  sessionsQuery,
  tableRows,
} from "./shopify-parse";

describe("Shopify config", () => {
  it("is not connected without a domain and credentials, listing env names only", () => {
    expect(readShopifyConfig({})).toEqual({
      ok: false,
      missing: ["SHOPIFY_STORE_DOMAIN", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"],
    });
    expect(readShopifyConfig({ SHOPIFY_STORE_DOMAIN: "x", SHOPIFY_CLIENT_ID: "id" })).toEqual({ ok: false, missing: ["SHOPIFY_CLIENT_SECRET"] });
  });

  it("accepts a static admin token or a Dev Dashboard client id and secret", () => {
    expect(readShopifyConfig({ SHOPIFY_STORE_DOMAIN: "htgolf.myshopify.com", SHOPIFY_ADMIN_TOKEN: "fake-token" })).toEqual({
      ok: true,
      domain: "htgolf.myshopify.com",
      baseUrl: "https://htgolf.myshopify.com",
      auth: { kind: "token", token: "fake-token" },
    });
    const c = readShopifyConfig({
      SHOPIFY_STORE_DOMAIN: "https://HTGolf.myshopify.com/admin",
      SHOPIFY_CLIENT_ID: "fake-id",
      SHOPIFY_CLIENT_SECRET: "fake-secret",
      SHOPIFY_API_BASE_URL: "http://127.0.0.1:9999/",
    });
    expect(c).toMatchObject({ ok: true, domain: "htgolf.myshopify.com", baseUrl: "http://127.0.0.1:9999", auth: { kind: "client" } });
    expect(normalizeShopDomain("htgolf")).toBe("htgolf.myshopify.com");
  });
});

describe("ShopifyQL parsing", () => {
  it("reads rows keyed by column name, as arrays, or as a JSON string", () => {
    const columns = [{ name: "day" }, { name: "total_sales" }];
    expect(tableRows({ columns, rows: [{ day: "2026-11-01", total_sales: "10.50" }] })).toEqual([{ day: "2026-11-01", total_sales: "10.50" }]);
    expect(tableRows({ columns, rows: [["2026-11-01", "10.50"]] })).toEqual([{ day: "2026-11-01", total_sales: "10.50" }]);
    expect(tableRows({ columns, rows: JSON.stringify([{ day: "2026-11-01" }]) })).toEqual([{ day: "2026-11-01" }]);
    expect(tableRows(null)).toEqual([]);
  });

  it("builds queries for both periods in one window", () => {
    const r = resolveRange("7d", "2026-11-30");
    expect(salesQuery(r)).toBe("FROM sales SHOW total_sales, orders TIMESERIES day SINCE 2026-11-16 UNTIL 2026-11-29 ORDER BY day ASC");
    expect(sessionsQuery(r)).toContain("SHOW sessions, sessions_that_completed_checkout");
    expect(abandonedSearch(r)).toBe("created_at:>=2026-11-15 AND created_at:<2026-12-01");
  });

  it("aligns days, fills gaps with zero and skips recovered checkouts", () => {
    const r = resolveRange("7d", "2026-11-30");
    const { current, previous } = buildShopDays(
      r,
      [
        { day: "2026-11-23", total_sales: "100.00", orders: "2" },
        { day: "2026-11-16T00:00:00", total_sales: "40", orders: "1" },
      ],
      [{ day: "2026-11-23", sessions: "50", sessions_that_completed_checkout: "2" }],
      [
        // 03:00 UTC on Nov 24 is Nov 23 in Los Angeles.
        { createdAt: "2026-11-24T03:00:00Z", completedAt: null, totalPriceSet: { shopMoney: { amount: "120.00" } } },
        { createdAt: "2026-11-23T18:00:00Z", completedAt: "2026-11-23T19:00:00Z", totalPriceSet: { shopMoney: { amount: "999" } } },
        { createdAt: "2026-12-05T18:00:00Z", completedAt: null, totalPriceSet: { shopMoney: { amount: "5" } } },
      ],
      "America/Los_Angeles",
    );
    expect(current).toHaveLength(7);
    expect(previous).toHaveLength(7);
    expect(current[0]).toEqual({ date: "2026-11-23", sales: 100, orders: 2, sessions: 50, convertedSessions: 2, abandoned: 1, abandonedValue: 120 });
    expect(current[1]).toMatchObject({ sales: 0, sessions: 0, abandoned: 0 });
    expect(previous[0]).toMatchObject({ date: "2026-11-16", sales: 40, orders: 1 });
  });

  it("keeps sessions null when the sessions report is missing", () => {
    const r = resolveRange("today", "2026-11-30");
    const { current } = buildShopDays(r, [], null, [], "America/Los_Angeles");
    expect(current[0].sessions).toBeNull();
  });
});
