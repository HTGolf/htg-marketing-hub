/** Pure pieces of the daily cron: the secret check and the skip-when-unchanged decision. Unit tested. */
import { timingSafeEqual } from "node:crypto";
import { teamDate } from "./schedule";

/**
 * Vercel Cron sends the project's CRON_SECRET as "Authorization: Bearer <secret>". Without a secret configured
 * the route refuses everything.
 */
export function isAuthorizedCron(header: string | null | undefined, secret: string | null | undefined): boolean {
  const want = secret?.trim();
  if (!want || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${want}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Why a scheduled run should be recorded as skipped with no model call, or null to run it: nothing to work from,
 * or exactly the same input as the last finished scheduled run.
 */
export function skipReason(
  input: { nothingNote?: string | null },
  hash: string,
  lastDone: { input_hash: string | null; created_at: string } | null,
): string | null {
  if (input.nothingNote) return input.nothingNote;
  if (lastDone && lastDone.input_hash === hash) return `Skipped, no changes since the last run (${teamDate(new Date(lastDone.created_at))}).`;
  return null;
}
