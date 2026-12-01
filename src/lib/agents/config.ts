/** Whether scheduled runs can happen on this deployment. Reads env names only, never values. */
export function scheduledRunsStatus(env: Record<string, string | undefined> = process.env): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!env.CRON_SECRET?.trim()) missing.push("CRON_SECRET");
  return { ready: missing.length === 0, missing };
}
