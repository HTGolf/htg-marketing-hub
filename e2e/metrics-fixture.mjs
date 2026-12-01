// Fixed, made-up performance data shared by the Shopify and Meta mocks and by the tests that check the numbers.
// Every value is a function of "days before today" in America/Los_Angeles, so totals are known for any range.

export const TIME_ZONE = "America/Los_Angeles";

export function laToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const DAY = 86_400_000;
const utc = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
export const addDays = (iso, n) => new Date(utc(iso) + n * DAY).toISOString().slice(0, 10);
export const daysAgo = (iso, today = laToday()) => Math.round((utc(today) - utc(iso)) / DAY);
export function datesBetween(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Shopify day `k` days ago. Recent 30 days sell a little more. */
export function shopDay(k) {
  const orders = 3 + (k % 3);
  return {
    sales: 300.25 + 25 * (k % 4) + (k <= 30 ? 40 : 0),
    orders,
    sessions: 200 + 10 * (k % 5) + (k <= 30 ? 15 : 0),
    converted: orders + (k <= 30 && k % 2 === 0 ? 1 : 0),
  };
}

/**
 * Refund variant, like a quiet month on the live store: no orders, and refunds push two days below zero. The
 * last 30 days total -$30 with 0 orders; the 30 before are all $0.
 */
export function shopDayRefunds(k) {
  const sales = k === 4 ? -45 : k === 11 ? -10 : k === 18 ? 25 : 0;
  return { sales, orders: 0, sessions: 20 + (k % 3), converted: 0 };
}

/** Abandoned checkouts created `k` days ago (noon in Los Angeles). One every third day, a few more lately; recovered ones (every 10) are not abandoned. */
export function checkoutsOn(k) {
  const out = [];
  if (k % 3 === 0) out.push({ value: 100 + k, completed: false });
  if (k <= 30 && k % 7 === 0) out.push({ value: 80, completed: false });
  if (k % 10 === 5) out.push({ value: 999, completed: true });
  return out;
}

/** Meta account day `k` days ago; null means no delivery that day (Meta leaves the row out). */
export function metaDay(k) {
  if (k % 17 === 16) return null;
  const spend = 50 + 5 * (k % 3);
  return {
    spend,
    linkClicks: 40 + 5 * (k % 4),
    purchases: 1 + (k % 2),
    purchaseValue: spend * 4 + (k <= 30 ? 20 : 0),
  };
}

export const AD_ACCOUNT_ID = "1234567890";

/** Ad-level rows for any range. The tiny ad has the best ROAS but too little spend to rank. */
export const ADS = [
  { id: "2001", name: "Wedge fitting reel", spend: 400, linkClicks: 320, purchases: 9, purchaseValue: 2600 },
  { id: "2002", name: "Junior set carousel", spend: 250, linkClicks: 200, purchases: 8, purchaseValue: 2600 },
  { id: "2003", name: "Tiny test ad", spend: 2, linkClicks: 3, purchases: 1, purchaseValue: 9000 },
  { id: "2004", name: "Gloves static", spend: 300, linkClicks: 150, purchases: 3, purchaseValue: 600 },
];
export const TOP_AD = ADS[1];
