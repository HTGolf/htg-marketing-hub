export interface SpendCapStatus {
  allowed: boolean;
  spentUsd: number;
  capUsd: number;
  remainingUsd: number;
  message?: string;
}

export function evaluateSpendCap(spentUsd: number, capUsd: number): SpendCapStatus {
  const remainingUsd = Math.max(0, capUsd - spentUsd);
  if (spentUsd >= capUsd) {
    return {
      allowed: false,
      spentUsd,
      capUsd,
      remainingUsd: 0,
      message: `Monthly AI spend cap reached ($${spentUsd.toFixed(2)} of $${capUsd.toFixed(
        2,
      )}). Raise the cap in Settings to continue.`,
    };
  }
  return { allowed: true, spentUsd, capUsd, remainingUsd };
}

/** First instant of the current month in UTC, ISO string. */
export function monthStartIso(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export class SpendCapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpendCapError";
  }
}
