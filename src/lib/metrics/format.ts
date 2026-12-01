/** Number formats for the performance cards: compact on cards, exact in titles. `—` for no data. */

export const NO_DATA = "—";

function currencyFormatter(currency: string, opts: Intl.NumberFormatOptions) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, ...opts });
  } catch {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", ...opts });
  }
}

/** "$842", "$1,234", "$12.4k", "$1.2M". */
export function moneyCompact(n: number | null | undefined, currency = "USD"): string {
  if (n == null || !Number.isFinite(n)) return NO_DATA;
  const abs = Math.abs(n);
  if (abs >= 10_000) {
    return currencyFormatter(currency, { notation: "compact", maximumFractionDigits: 1 }).format(n).replace("K", "k");
  }
  return currencyFormatter(currency, { maximumFractionDigits: 0 }).format(n);
}

/** "$1,234.56" for titles and tooltips. */
export function moneyExact(n: number | null | undefined, currency = "USD"): string {
  if (n == null || !Number.isFinite(n)) return NO_DATA;
  return currencyFormatter(currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

/** Cents always: CPC and "per $1" values. */
export const moneyCents = moneyExact;

/** "842", "1,234", "12.4k". */
export function countCompact(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return NO_DATA;
  if (Math.abs(n) >= 10_000) {
    return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n).replace("K", "k");
  }
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

export function countExact(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return NO_DATA;
  return new Intl.NumberFormat("en-US").format(n);
}

/** 0.0243 -> "2.4%", tiny non-zero -> "<0.1%". */
export function percent(n: number | null | undefined, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return NO_DATA;
  if (n > 0 && n < 0.001) return "<0.1%";
  return `${(n * 100).toFixed(digits)}%`;
}

/** ROAS as a multiple: 4.2 -> "4.20×". */
export function multiple(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return NO_DATA;
  return `${n.toFixed(2)}×`;
}
