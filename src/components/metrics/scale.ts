/**
 * Pure scale and tick maths for the performance charts. Kept free of React so it is unit tested.
 *
 * Domains always include zero (a value axis for money should show where zero is), extend below zero when the
 * data does (refund days make negative sales), and are rounded out to "nice" steps so every tick label is
 * distinct once formatted to the returned number of decimals.
 */

export interface Scale {
  /** Bottom and top of the plotted range (data units). */
  min: number;
  max: number;
  /** Tick values from min to max, evenly spaced by `step`, always including 0. */
  ticks: number[];
  step: number;
  /** Decimal places needed to label every tick distinctly (0 or 2 for money). */
  decimals: number;
}

const finite = (values: Iterable<number | null | undefined>): number[] => {
  const out: number[] = [];
  for (const v of values) if (typeof v === "number" && Number.isFinite(v)) out.push(v);
  return out;
};

/** Smallest of 1, 2, 2.5, 5 × 10^k at or above `raw`, never below `minStep`. */
export function niceStep(raw: number, minStep = 0.01): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return Math.max(minStep, 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * (1 - 1e-9)) ?? 10 * mag;
  return Math.max(step, minStep);
}

const roundTo = (n: number, step: number) => {
  // Kill float noise (0.30000000000000004) at a precision finer than the step.
  const digits = Math.max(0, Math.min(10, 2 - Math.floor(Math.log10(step))));
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  return r === 0 ? 0 : r; // no -0
};

/** Decimals needed for money labels: 0 when every tick is whole, otherwise cents. */
function moneyDecimals(ticks: number[]): number {
  return ticks.every((t) => Math.abs(t - Math.round(t)) < 1e-9) ? 0 : 2;
}

/**
 * A value axis for the given series values. `count` is the target number of intervals; the result has at most
 * `count + 2`. `minStep` keeps money ticks at whole cents or more.
 */
export function niceScale(values: Iterable<number | null | undefined>, { count = 4, minStep = 0.01 } = {}): Scale {
  const vs = finite(values);
  let lo = Math.min(0, ...vs);
  let hi = Math.max(0, ...vs);
  if (hi === lo) hi = lo + 1; // all zero (or no data): 0 to 1
  const span = hi - lo;
  const fit = (start: number) => {
    let step = start;
    let first = 0;
    let last = 0;
    for (let guard = 0; guard < 20; guard++) {
      first = Math.floor(lo / step + 1e-9);
      last = Math.ceil(hi / step - 1e-9);
      if (last - first <= count + 1) break;
      step = niceStep(step * 1.01, minStep);
    }
    return { step, first, last };
  };
  // Try the step for `count` and for `count + 1` intervals; keep whichever hugs the data more tightly.
  const [a, b] = [fit(niceStep(span / count, minStep)), fit(niceStep(span / (count + 1), minStep))];
  const extent = (f: typeof a) => (f.last - f.first) * f.step;
  const best = extent(b) < extent(a) - 1e-9 ? b : a;
  const { step } = best;
  const ticks: number[] = [];
  for (let i = best.first; i <= best.last; i++) ticks.push(roundTo(i * step, step));
  lo = ticks[0];
  hi = ticks[ticks.length - 1];
  return { min: lo, max: hi, ticks, step, decimals: moneyDecimals(ticks) };
}

/** 0..1 position of `v` in [min, max] (0 = bottom). */
export function position(v: number, min: number, max: number): number {
  return max === min ? 0 : (v - min) / (max - min);
}

/**
 * Domain for a sparkline: no ticks, just room for every value with zero included, so a refund day dips below
 * a visible baseline instead of off the tile. A flat series sits on the bottom edge.
 */
export function sparkDomain(values: Iterable<number | null | undefined>): { min: number; max: number } {
  const vs = finite(values);
  const min = Math.min(0, ...vs);
  const max = Math.max(0, ...vs);
  return max === min ? { min, max: min + 1 } : { min, max };
}

/** Clamp to 0..1, mapping NaN to 0. */
export function unit(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}
