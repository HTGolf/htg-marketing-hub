/**
 * Groups daily numbers for the trend chart and sparklines: one point per day, or one per week on long ranges.
 * Weeks are counted back from the last day, so the latest point is always a full week (only the first may be
 * short). Pure: totals on the page always come from the daily rows, never from these buckets.
 */
import type { Granularity } from "./types";

export interface Bucket {
  /** First and last date in the bucket (inclusive). */
  start: string;
  end: string;
  /** Index range into the daily array: [from, to). */
  from: number;
  to: number;
}

/** Buckets for consecutive daily `dates`. */
export function bucketDates(dates: string[], granularity: Granularity): Bucket[] {
  if (granularity === "day") return dates.map((d, i) => ({ start: d, end: d, from: i, to: i + 1 }));
  const out: Bucket[] = [];
  for (let to = dates.length; to > 0; to -= 7) {
    const from = Math.max(0, to - 7);
    out.unshift({ start: dates[from], end: dates[to - 1], from, to });
  }
  return out;
}

/**
 * Weekly buckets without a short leading week: a one or two day "week" would plot as a cliff at the start of
 * the chart. Those days still count in every total; only the chart leaves them out (the page says so).
 */
export function chartBuckets(buckets: Bucket[]): Bucket[] {
  const first = buckets[0];
  const weekly = buckets.some((b) => b.to - b.from > 1);
  return weekly && buckets.length > 1 && first.to - first.from < 7 ? buckets.slice(1) : buckets;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Sum per bucket. A bucket where every day is null (e.g. sessions unavailable) stays null. */
export function sumBy(values: (number | null)[], buckets: Bucket[]): (number | null)[] {
  return buckets.map((b) => {
    let total = 0;
    let any = false;
    for (let i = b.from; i < b.to; i++) {
      const v = values[i];
      if (v == null || !Number.isFinite(v)) continue;
      total += v;
      any = true;
    }
    return any ? cents(total) : null;
  });
}

/** A ratio per bucket from the bucket's sums (never an average of daily ratios); null on a zero base. */
export function ratioBy(numerator: (number | null)[], denominator: (number | null)[], buckets: Bucket[]): (number | null)[] {
  const n = sumBy(numerator, buckets);
  const d = sumBy(denominator, buckets);
  return buckets.map((_, i) => {
    const a = n[i];
    const b = d[i];
    return a == null || b == null || b === 0 ? null : a / b;
  });
}

/** `values` stretched or cut to `length`, so a comparison series lines up with the current one. */
export function alignTo<T>(values: T[], length: number): (T | null)[] {
  return Array.from({ length }, (_, i) => (i < values.length ? values[i] : null));
}
