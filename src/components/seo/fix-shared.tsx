"use client";

import { lengthGuide, LENGTH_RULES, type LengthStatus } from "@/lib/seo/fix-length";
import type { FixField } from "@/lib/seo/fix-targets";

export type Answer = { ok: boolean; status: number; body: Record<string, unknown> };

/** POST JSON; a network failure comes back as status 0 so the caller can keep the same idempotency key. */
export async function postJson(url: string, body: unknown): Promise<Answer> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, body: json };
  } catch {
    return { ok: false, status: 0, body: { error: "Couldn't reach the server. Check the connection and try again." } };
  }
}

export const errorOf = (a: Answer, fallback: string) => (typeof a.body.error === "string" ? a.body.error : fallback);

export const newKey = () => crypto.randomUUID();

const TONE: Record<LengthStatus, string> = {
  empty: "text-muted",
  short: "text-warn",
  good: "text-good",
  long: "text-warn",
  too_long: "text-bad",
};
const BAR: Record<LengthStatus, string> = {
  empty: "bg-fg-2",
  short: "bg-warn",
  good: "bg-good",
  long: "bg-warn",
  too_long: "bg-bad",
};

/** Live length guidance under a box: count, target and a plain sentence. */
export function LengthMeter({ field, value, testId }: { field: FixField; value: string; testId?: string }) {
  const g = lengthGuide(field, value);
  const rule = LENGTH_RULES[field];
  const pct = Math.min(100, Math.round((g.count / Math.max(rule.idealMax, 1)) * 100));
  return (
    <div className="mt-2" data-testid={testId} data-status={g.status} aria-live="polite">
      <div className="h-1 overflow-hidden rounded-full bg-chart-track" aria-hidden>
        <div className={`h-full rounded-full ${BAR[g.status]}`} style={{ width: `${Math.max(2, pct)}%` }} />
      </div>
      <p className={`mt-1.5 flex flex-wrap justify-between gap-x-3 text-[0.75rem] ${TONE[g.status]}`}>
        <span>{g.message}</span>
        <span className="tabular-nums text-muted">
          {g.count} / {field === "image_alt" ? `under ${rule.idealMax}` : `${rule.idealMin}–${rule.idealMax}`}
        </span>
      </p>
    </div>
  );
}
