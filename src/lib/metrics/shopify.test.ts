import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasShopifyScope, shopifyPermissionMessage, shopifyPermissionShort } from "./shopify-parse";
import { checkShopify, fetchShopifyMetrics } from "./shopify";
import { resolveRange } from "./range";

describe("Shopify permission messages", () => {
  it("treats a write scope as including its read scope", () => {
    expect(hasShopifyScope(["write_orders"], "read_orders")).toBe(true);
    expect(hasShopifyScope(["read_products"], "read_orders")).toBe(false);
  });

  it("says what to do for each capability", () => {
    expect(shopifyPermissionMessage("reports", null)).toBe(
      "Shopify refused the sales and visitor reports. Add the read_reports scope to the app in the Dev Dashboard, release a new app version, approve the update on the store, and declare Protected customer data access.",
    );
    expect(shopifyPermissionMessage("checkouts", null)).toMatch(/abandoned checkouts\. Add the read_orders scope/);
    expect(shopifyPermissionMessage("checkouts", ["read_reports"])).toMatch(
      /The app doesn't have the read_orders scope\./,
    );
    expect(shopifyPermissionMessage("reports", ["read_reports"])).toMatch(
      /although the app has read_reports\. Request Protected customer data access/,
    );
    expect(shopifyPermissionMessage("reports", [], "token")).toMatch(
      /custom app in the store admin.*SHOPIFY_ADMIN_TOKEN/,
    );
    expect(shopifyPermissionShort("checkouts", null)).toBe("Needs the read_orders scope");
    expect(shopifyPermissionShort("reports", ["read_reports"])).toBe("Needs customer data access");
  });
});

/** A fake Shopify: token exchange, then GraphQL answered per query name; `deny` refuses those queries. */
function fakeShopify({
  deny = [] as string[],
  scopes = ["read_reports"] as string[] | null,
  checkout = null as null | ((args: { after: string | null; first: number }) => Response),
} = {}) {
  const seen: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.endsWith("/admin/oauth/access_token")) return json({ access_token: "t", expires_in: 86399 });
    const { query } = JSON.parse(String(init?.body ?? "{}")) as { query: string };
    const name = /query (\w+)/.exec(query)?.[1] ?? "?";
    seen.push(name);
    const denied = { data: null, errors: [{ message: "Access denied", extensions: { code: "ACCESS_DENIED" } }] };
    if (deny.includes(name)) return json(denied);
    const table = {
      tableData: { columns: [{ name: "day" }, { name: "total_sales" }, { name: "orders" }], rows: [] },
      parseErrors: [],
    };
    switch (name) {
      case "HubShop":
        return json({ data: { shop: { name: "HT Golf" } } });
      case "HubScopes":
        return scopes
          ? json({ data: { currentAppInstallation: { accessScopes: scopes.map((handle) => ({ handle })) } } })
          : json(denied);
      case "HubProbeReports":
        return json({ data: { sales: table } });
      case "HubProbeCheckouts":
        return json({ data: { abandonedCheckouts: { nodes: [] } } });
      case "HubReports":
        return json({ data: { shop: { currencyCode: "USD" }, sales: table, sessions: table } });
      case "HubAbandoned":
        if (checkout) return checkout(JSON.parse(String(init?.body)).variables);
        return json({ data: { abandonedCheckouts: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } });
    }
    return json({ errors: "Not Found" }, 404);
  });
  return { fn, seen };
}

describe("Shopify connector with refused permissions", () => {
  let now = 1_000_000_000_000;
  beforeEach(() => {
    vi.stubEnv("SHOPIFY_STORE_DOMAIN", `store-${now}.myshopify.com`);
    vi.stubEnv("SHOPIFY_CLIENT_ID", " id ");
    vi.stubEnv("SHOPIFY_CLIENT_SECRET", " secret ");
    vi.stubEnv("SHOPIFY_ADMIN_TOKEN", "");
    vi.stubEnv("SHOPIFY_API_BASE_URL", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    now += 120_000;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Settings is connected only when Home's queries work too", async () => {
    vi.stubGlobal("fetch", fakeShopify().fn);
    expect(await checkShopify(now)).toMatchObject({ status: "connected", detail: "HT Golf" });
  });

  it("Settings names the refused capability and the missing scope", async () => {
    const { fn, seen } = fakeShopify({ deny: ["HubProbeCheckouts"], scopes: ["read_reports"] });
    vi.stubGlobal("fetch", fn);
    const s = await checkShopify(now);
    expect(s).toMatchObject({ status: "error", problem: "permission", detail: "HT Golf" });
    expect(s.message).toMatch(/refused abandoned checkouts\. The app doesn't have the read_orders scope\./);
    expect(seen).toContain("HubScopes");
    // Cached briefly: no new calls within the minute.
    const calls = fn.mock.calls.length;
    await checkShopify(now + 1000);
    expect(fn.mock.calls.length).toBe(calls);
  });

  it("Home keeps sales when abandoned checkouts are refused", async () => {
    vi.stubGlobal("fetch", fakeShopify({ deny: ["HubAbandoned"], scopes: null }).fn);
    const m = await fetchShopifyMetrics(resolveRange("7d", "2026-11-30"));
    expect(m.current).toHaveLength(7);
    expect(m.abandonedError).toEqual({
      message: expect.stringMatching(/refused abandoned checkouts\. Add the read_orders scope/),
      short: "Needs the read_orders scope",
    });
  });

  it("Home explains a refused sales report", async () => {
    vi.stubGlobal("fetch", fakeShopify({ deny: ["HubReports"], scopes: ["read_orders"] }).fn);
    await expect(fetchShopifyMetrics(resolveRange("7d", "2026-11-30"))).rejects.toThrow(
      /refused the sales and visitor reports\. The app doesn't have the read_reports scope\./,
    );
  });

  it("retries an interrupted HTTP 200 page from its own cursor, preserving completed pages exactly once", async () => {
    const attempts: { after: string | null; first: number }[] = [];
    const checkout = (args: { after: string | null; first: number }) => {
      attempts.push(args);
      if (attempts.length === 2) return new Response('{"data":');
      return Response.json({
        data: {
          abandonedCheckouts: {
            nodes: [
              {
                createdAt: "2026-11-29T20:00:00Z",
                completedAt: null,
                totalPriceSet: { shopMoney: { amount: "12.25" } },
              },
            ],
            pageInfo: { hasNextPage: !args.after, endCursor: args.after ? null : "next" },
          },
        },
      });
    };
    vi.stubGlobal("fetch", fakeShopify({ checkout }).fn);
    const m = await fetchShopifyMetrics(resolveRange("7d", "2026-11-30"));
    expect(m.abandonedError).toBeNull();
    expect(attempts.map((a) => a.after)).toEqual([null, "next", "next"]);
    expect(attempts[2].first).toBeLessThan(attempts[1].first);
    expect(m.current.at(-1)).toMatchObject({ abandoned: 2, abandonedValue: 24.5 });
  });

  it.each([
    "",
    "null",
    "<html>private response</html>",
    '{"data":{"abandonedCheckouts":null}}',
    '{"data":{"abandonedCheckouts":{"nodes":[],"pageInfo":{"hasNextPage":true,"endCursor":null}}}}',
  ])("rejects repeated invalid checkout bodies without hiding sales or leaking content (%#)", async (body) => {
    const { fn, seen } = fakeShopify({ checkout: () => new Response(body) });
    vi.stubGlobal("fetch", fn);
    const m = await fetchShopifyMetrics(resolveRange("7d", "2026-11-30"));
    expect(m.current).toHaveLength(7);
    expect(m.abandonedError?.message).toMatch(/checkout/i);
    expect(m.abandonedError?.message).not.toMatch(/200|private response/);
    expect(seen.filter((n) => n === "HubAbandoned")).toHaveLength(2);
  });
});
