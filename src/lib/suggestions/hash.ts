/**
 * Input hashing, staleness and the regeneration rate limit. Pure (node:crypto only), so it is unit tested.
 * The hash is taken over a canonical JSON form: object keys sorted, undefined dropped, so the same data always
 * gives the same hash however it was built.
 */
import { createHash } from "node:crypto";

/** JSON with object keys sorted at every level. Undefined values and functions are left out, like JSON.stringify. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const s = JSON.stringify(value);
    return s === undefined ? "null" : s;
  }
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : stableStringify(v))).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && typeof v !== "function")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

export function hashInput(summary: unknown): string {
  return createHash("sha256").update(stableStringify(summary)).digest("hex");
}

/** Saved suggestions are stale when they were written from different data. */
export function isStale(saved: { input_hash: string } | null | undefined, currentHash: string): boolean {
  return Boolean(saved && saved.input_hash !== currentHash);
}

/** Same data asked again within this window: answer with the saved set instead of calling the model. */
export const SAME_INPUT_COOLDOWN_MS = 60_000;
/** Any request this soon after the last one (a double click, two people at once) gets the saved set. */
export const ANY_INPUT_COOLDOWN_MS = 10_000;

/**
 * True when a regeneration request should be answered from the saved row instead of the model: the same input
 * written under a minute ago, or anything written in the last few seconds.
 */
export function shouldReuse(saved: { input_hash: string; created_at: string } | null | undefined, currentHash: string, now: number = Date.now()): boolean {
  if (!saved) return false;
  const age = now - Date.parse(saved.created_at);
  if (!Number.isFinite(age) || age < 0) return saved.input_hash === currentHash;
  if (age < ANY_INPUT_COOLDOWN_MS) return true;
  return saved.input_hash === currentHash && age < SAME_INPUT_COOLDOWN_MS;
}
