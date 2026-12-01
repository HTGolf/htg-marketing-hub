import type { MetaDay, ShopDay } from "./types";

/** The owner's goal: every $5 in ads should bring $30 in sales, i.e. $6 back per $1. */
export const ROAS_TARGET = 6;
/** A previous-period base below this is too small for a percentage; show "was N" instead. */
export const TINY_BASE = 5;

/** a / b, or null when b is zero or either side is missing. */
export function ratio(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return a / b;
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ShopTotals {
  sales: number;
  orders: number;
  sessions: number | null;
  conversion: number | null;
  abandoned: number;
  abandonedValue: number;
}

export function summarizeShop(days: ShopDay[]): ShopTotals {
  const hasSessions = days.length > 0 && days.every((d) => d.sessions != null && d.convertedSessions != null);
  const sessions = hasSessions ? sum(days.map((d) => d.sessions ?? 0)) : null;
  const converted = hasSessions ? sum(days.map((d) => d.convertedSessions ?? 0)) : null;
  return {
    sales: round2(sum(days.map((d) => d.sales))),
    orders: sum(days.map((d) => d.orders)),
    sessions,
    // Period rate from the period's sums, never an average of daily rates.
    conversion: ratio(converted, sessions),
    abandoned: sum(days.map((d) => d.abandoned)),
    abandonedValue: round2(sum(days.map((d) => d.abandonedValue))),
  };
}

export interface MetaTotals {
  spend: number;
  linkClicks: number;
  cpc: number | null;
  purchases: number;
  purchaseValue: number;
  roas: number | null;
}

export function summarizeMeta(days: MetaDay[]): MetaTotals {
  const spend = round2(sum(days.map((d) => d.spend)));
  const linkClicks = sum(days.map((d) => d.linkClicks));
  const purchaseValue = round2(sum(days.map((d) => d.purchaseValue)));
  return {
    spend,
    linkClicks,
    cpc: ratio(spend, linkClicks),
    purchases: sum(days.map((d) => d.purchases)),
    purchaseValue,
    roas: ratio(purchaseValue, spend),
  };
}

/** All Shopify sales divided by all Meta spend. Labelled "Blended"; never mixed with Meta-attributed ROAS. */
export function blendedReturn(totalSales: number | null, adSpend: number | null): number | null {
  return ratio(totalSales, adSpend);
}

export type Better = "higher" | "lower" | "neutral";

export interface DeltaView {
  /** pct/pts: a change; was: tiny previous base shown as a value; none: nothing to compare. */
  kind: "pct" | "pts" | "was" | "none";
  text: string;
  direction: "up" | "down" | "flat";
  tone: "good" | "bad" | "neutral";
}

export interface DeltaOptions {
  better: Better;
  /** "pct" for relative change, "pts" for a rate's change in percentage points. */
  mode?: "pct" | "pts";
  /** Formats the previous value for "was …". */
  formatPrev: (n: number) => string;
  /** Overrides the tiny-base test (ratios decide from their denominators). */
  tiny?: boolean;
  /** Running period: show the change but never colour it. */
  partial?: boolean;
}

export function computeDelta(cur: number | null, prev: number | null, opts: DeltaOptions): DeltaView {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev)) {
    return { kind: "none", text: "", direction: "flat", tone: "neutral" };
  }
  // A percentage from a zero or negative base is meaningless (refunds can push sales below zero): show the
  // base instead ("was -$30"). Rates in points are fine from zero.
  const tiny = (opts.tiny ?? Math.abs(prev) < TINY_BASE) || (opts.mode !== "pts" && prev <= 0);
  if (tiny) return { kind: "was", text: `was ${opts.formatPrev(prev)}`, direction: "flat", tone: "neutral" };

  const toneFor = (direction: "up" | "down" | "flat"): DeltaView["tone"] => {
    if (opts.partial || opts.better === "neutral" || direction === "flat") return "neutral";
    const good = (direction === "up") === (opts.better === "higher");
    return good ? "good" : "bad";
  };

  if (opts.mode === "pts") {
    const pts = (cur - prev) * 100;
    const shown = Math.abs(pts) < 0.05 ? 0 : pts;
    const direction = shown > 0 ? "up" : shown < 0 ? "down" : "flat";
    const text = direction === "flat" ? "±0 pts" : `${Math.abs(shown).toFixed(1)} pts`;
    return { kind: "pts", text, direction, tone: toneFor(direction) };
  }

  const pct = (cur - prev) / Math.abs(prev);
  const rounded = Math.round(pct * 100);
  const direction = rounded > 0 ? "up" : rounded < 0 ? "down" : "flat";
  let text: string;
  if (direction === "flat") text = "±0%";
  else if (pct >= 9.995) text = "10×+";
  else text = `${Math.abs(rounded)}%`;
  return { kind: "pct", text, direction, tone: toneFor(direction) };
}

/** Bullet bar scale: at least the target plus headroom, and room for the value. */
export function bulletMax(value: number | null, target: number): number {
  const v = value != null && Number.isFinite(value) ? value : 0;
  const top = Math.max(target * 1.5, v * 1.1);
  return Math.ceil(top);
}
