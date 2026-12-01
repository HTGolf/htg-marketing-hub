// Fake Shopify Admin API: the client credentials token endpoint and the GraphQL queries the app sends
// (shopifyqlQuery for sales and sessions, abandonedCheckouts, shop). The app reaches it via SHOPIFY_API_BASE_URL.
import http from "node:http";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { checkoutsOn, datesBetween, daysAgo, laToday, shopDay as normalDay, shopDayRefunds } from "./metrics-fixture.mjs";

export const CLIENT_ID = "e2e-fake-client-id";
export const CLIENT_SECRET = "e2e-fake-client-secret";

function shopifyql(query, shopDay) {
  const since = /SINCE (\d{4}-\d{2}-\d{2})/.exec(query)?.[1];
  const until = /UNTIL (\d{4}-\d{2}-\d{2})/.exec(query)?.[1];
  if (!since || !until) return { tableData: null, parseErrors: ["e2e mock: SINCE and UNTIL dates required"] };
  const today = laToday();
  const days = datesBetween(since, until);
  if (/FROM sales/.test(query)) {
    return {
      parseErrors: [],
      tableData: {
        columns: [
          { name: "day", dataType: "DAY_TIMESTAMP", displayName: "Day" },
          { name: "total_sales", dataType: "MONEY", displayName: "Total sales" },
          { name: "orders", dataType: "INTEGER", displayName: "Orders" },
        ],
        rows: days.map((day) => {
          const s = shopDay(daysAgo(day, today));
          return { day, total_sales: s.sales.toFixed(2), orders: String(s.orders) };
        }),
      },
    };
  }
  if (/FROM sessions/.test(query)) {
    return {
      parseErrors: [],
      tableData: {
        columns: [
          { name: "day", dataType: "DAY_TIMESTAMP", displayName: "Day" },
          { name: "sessions", dataType: "INTEGER", displayName: "Sessions" },
          { name: "sessions_that_completed_checkout", dataType: "INTEGER", displayName: "Sessions that completed checkout" },
        ],
        rows: days.map((day) => {
          const s = shopDay(daysAgo(day, today));
          return { day, sessions: String(s.sessions), sessions_that_completed_checkout: String(s.converted) };
        }),
      },
    };
  }
  return { tableData: null, parseErrors: ["e2e mock: unknown dataset"] };
}

function checkouts(search) {
  const from = /created_at:>=(\d{4}-\d{2}-\d{2})/.exec(search ?? "")?.[1];
  const to = /created_at:<(\d{4}-\d{2}-\d{2})/.exec(search ?? "")?.[1];
  const today = laToday();
  const nodes = [];
  for (const day of datesBetween(from, to)) {
    if (day >= to) break;
    for (const c of checkoutsOn(daysAgo(day, today))) {
      // Noon in Los Angeles is 20:00 UTC (19:00 in summer); either way the same calendar day.
      const createdAt = `${day}T20:00:00Z`;
      nodes.push({
        createdAt,
        completedAt: c.completed ? `${day}T21:00:00Z` : null,
        totalPriceSet: { shopMoney: { amount: c.value.toFixed(2), currencyCode: "USD" } },
      });
    }
  }
  return nodes;
}

/**
 * `deny` lists root fields refused with ACCESS_DENIED (as Shopify does for a missing scope or protected customer
 * data access); `scopes` is what currentAppInstallation.accessScopes reports.
 * `variant: "refunds"` serves shopDayRefunds instead of the normal days.
 */
export function start({ port = 0, deny = [], scopes = ["read_reports", "read_orders"], variant = "normal" } = {}) {
  const shopDay = variant === "refunds" ? shopDayRefunds : normalDay;
  const requests = [];
  const tokens = new Set();
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url, "http://mock");
      const raw = Buffer.concat(chunks).toString();
      const send = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === "/__requests") return send(200, requests);
      requests.push({ method: req.method, path: url.pathname });

      if (url.pathname === "/admin/oauth/access_token" && req.method === "POST") {
        const form = new URLSearchParams(raw);
        if (form.get("grant_type") !== "client_credentials" || form.get("client_id") !== CLIENT_ID || form.get("client_secret") !== CLIENT_SECRET) {
          return send(400, { error: "invalid_client" });
        }
        const token = `e2e-shop-token-${crypto.randomBytes(6).toString("hex")}`;
        tokens.add(token);
        return send(200, { access_token: token, scope: "read_reports,read_orders", expires_in: 86399 });
      }

      const gql = /^\/admin\/api\/([\d-]+)\/graphql\.json$/.exec(url.pathname);
      if (gql && req.method === "POST") {
        if (!tokens.has(req.headers["x-shopify-access-token"])) return send(401, { errors: "[API] Invalid API key or access token" });
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          return send(400, { errors: "bad json" });
        }
        const q = body.query ?? "";
        const v = body.variables ?? {};
        const data = {};
        const errors = [];
        const refuse = (field) => {
          errors.push({ message: `Access denied for ${field} field.`, extensions: { code: "ACCESS_DENIED" }, path: [field] });
          return null;
        };
        if (/currentAppInstallation/.test(q)) {
          data.currentAppInstallation = { accessScopes: scopes.map((handle) => ({ handle })) };
        }
        if (/shop\s*\{\s*currencyCode/.test(q)) data.shop = { currencyCode: "USD" };
        if (/shop\s*\{\s*name/.test(q)) data.shop = { name: "HTG e2e store" };
        const reports = deny.includes("shopifyqlQuery");
        if (/sales:\s*shopifyqlQuery/.test(q)) data.sales = reports ? refuse("sales") : shopifyql(v.sales, shopDay);
        if (/sessions:\s*shopifyqlQuery/.test(q)) data.sessions = reports ? refuse("sessions") : shopifyql(v.sessions, shopDay);
        if (/abandonedCheckouts\(/.test(q)) {
          data.abandonedCheckouts = deny.includes("abandonedCheckouts")
            ? refuse("abandonedCheckouts")
            : { nodes: checkouts(v.query), pageInfo: { hasNextPage: false, endCursor: null } };
        }
        return send(200, { data, ...(errors.length ? { errors } : {}), extensions: { version: gql[1] } });
      }
      return send(404, { errors: "Not Found" });
    });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: actual } = server.address();
      resolve({ url: `http://127.0.0.1:${actual}`, requests, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const s = await start({ port: Number(process.env.MOCK_SHOPIFY_PORT ?? 8788) });
  console.log(`mock-shopify listening on ${s.url}`);
}
