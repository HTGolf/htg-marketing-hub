import { describe, expect, it } from "vitest";
import { blendedReturn, bulletMax, computeDelta, ratio, summarizeMeta, summarizeShop } from "./calc";
import { countCompact, moneyCompact, moneyExact, multiple, percent } from "./format";

describe("computeDelta with refunds (zero or negative values)", () => {
  const money = (n: number) => (n < 0 ? `-$${Math.abs(n)}` : `$${n}`);
  it("shows the base, not a percentage, from a zero or negative base", () => {
    expect(computeDelta(-30, 0, { better: "higher", formatPrev: money })).toMatchObject({ kind: "was", text: "was $0", tone: "neutral" });
    expect(computeDelta(200, -30, { better: "higher", formatPrev: money })).toMatchObject({ kind: "was", text: "was -$30", tone: "neutral" });
    expect(computeDelta(200, 0, { better: "higher", formatPrev: money, tiny: false })).toMatchObject({ kind: "was" });
  });
  it("a fall from a real base into negative reads as down and bad", () => {
    expect(computeDelta(-30, 500, { better: "higher", formatPrev: money })).toMatchObject({ kind: "pct", direction: "down", tone: "bad" });
  });
  it("rates in points still compare from zero", () => {
    expect(computeDelta(0.02, 0, { better: "higher", formatPrev: String, mode: "pts", tiny: false })).toMatchObject({ kind: "pts", text: "2.0 pts" });
  });
  it("bulletMax ignores NaN and Infinity", () => {
    expect(bulletMax(NaN, 6)).toBe(9);
    expect(bulletMax(Infinity, 6)).toBe(9);
  });
});

const fmt = (n: number) => String(n);

describe("ratios and totals", () => {
  it("returns null instead of dividing by zero", () => {
    expect(ratio(10, 0)).toBeNull();
    expect(ratio(null, 5)).toBeNull();
    expect(ratio(30, 5)).toBe(6);
    expect(blendedReturn(3000, 500)).toBe(6);
    expect(blendedReturn(3000, 0)).toBeNull();
  });

  it("sums Shopify days and takes conversion from the sums", () => {
    const t = summarizeShop([
      { date: "a", sales: 100.1, orders: 2, sessions: 100, convertedSessions: 2, abandoned: 1, abandonedValue: 50 },
      { date: "b", sales: 200.2, orders: 1, sessions: 300, convertedSessions: 1, abandoned: 0, abandonedValue: 0 },
    ]);
    expect(t).toEqual({ sales: 300.3, orders: 3, sessions: 400, conversion: 3 / 400, abandoned: 1, abandonedValue: 50 });
  });

  it("leaves sessions and conversion empty when the report was unavailable", () => {
    const t = summarizeShop([{ date: "a", sales: 1, orders: 1, sessions: null, convertedSessions: null, abandoned: 0, abandonedValue: 0 }]);
    expect(t.sessions).toBeNull();
    expect(t.conversion).toBeNull();
  });

  it("sums Meta days; zero spend gives no ROAS or CPC", () => {
    expect(summarizeMeta([{ date: "a", spend: 0, linkClicks: 0, purchases: 0, purchaseValue: 0 }])).toMatchObject({
      spend: 0,
      roas: null,
      cpc: null,
    });
    const t = summarizeMeta([
      { date: "a", spend: 50, linkClicks: 40, purchases: 2, purchaseValue: 200 },
      { date: "b", spend: 50, linkClicks: 60, purchases: 1, purchaseValue: 100 },
    ]);
    expect(t).toEqual({ spend: 100, linkClicks: 100, cpc: 1, purchases: 3, purchaseValue: 300, roas: 3 });
  });
});

describe("deltas", () => {
  it("colours by meaning", () => {
    expect(computeDelta(120, 100, { better: "higher", formatPrev: fmt })).toEqual({ kind: "pct", text: "20%", direction: "up", tone: "good" });
    expect(computeDelta(80, 100, { better: "higher", formatPrev: fmt }).tone).toBe("bad");
    // Lower is better: CPC and abandoned carts going up is bad.
    expect(computeDelta(1.2, 1, { better: "lower", formatPrev: fmt, tiny: false }).tone).toBe("bad");
    expect(computeDelta(8, 10, { better: "lower", formatPrev: fmt }).tone).toBe("good");
    // Spend is neutral both ways.
    expect(computeDelta(150, 100, { better: "neutral", formatPrev: fmt }).tone).toBe("neutral");
  });

  it("shows 'was N' on a tiny base instead of a red -100%", () => {
    expect(computeDelta(0, 1, { better: "higher", formatPrev: fmt })).toEqual({ kind: "was", text: "was 1", direction: "flat", tone: "neutral" });
    expect(computeDelta(3, 4.99, { better: "higher", formatPrev: (n) => `$${n}` }).text).toBe("was $4.99");
    expect(computeDelta(1, 2, { better: "higher", formatPrev: fmt, tiny: false }).kind).toBe("pct");
  });

  it("handles flat, huge and missing values", () => {
    expect(computeDelta(100.2, 100, { better: "higher", formatPrev: fmt }).text).toBe("±0%");
    expect(computeDelta(1200, 100, { better: "higher", formatPrev: fmt }).text).toBe("10×+");
    expect(computeDelta(null, 100, { better: "higher", formatPrev: fmt }).kind).toBe("none");
  });

  it("uses points for rates and stays neutral for a running day", () => {
    expect(computeDelta(0.03, 0.025, { better: "higher", mode: "pts", formatPrev: fmt, tiny: false })).toEqual({
      kind: "pts",
      text: "0.5 pts",
      direction: "up",
      tone: "good",
    });
    expect(computeDelta(50, 100, { better: "higher", formatPrev: fmt, partial: true }).tone).toBe("neutral");
  });

  it("scales the bullet bar to fit the target and the value", () => {
    expect(bulletMax(4, 6)).toBe(9);
    expect(bulletMax(12, 6)).toBe(14);
    expect(bulletMax(null, 6)).toBe(9);
  });
});

describe("formats", () => {
  it("compacts on cards and uses — for no data", () => {
    expect(moneyCompact(842)).toBe("$842");
    expect(moneyCompact(9876.4)).toBe("$9,876");
    expect(moneyCompact(12_450)).toBe("$12.5k");
    expect(moneyCompact(null)).toBe("—");
    expect(moneyExact(1234.5)).toBe("$1,234.50");
    expect(countCompact(1234)).toBe("1,234");
    expect(countCompact(25_300)).toBe("25.3k");
    expect(percent(0.0243)).toBe("2.4%");
    expect(percent(0.0004)).toBe("<0.1%");
    expect(percent(null)).toBe("—");
    expect(multiple(4.2)).toBe("4.20×");
  });
});
