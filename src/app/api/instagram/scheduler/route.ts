import { NextResponse } from "next/server";
import { scheduledRunsStatus } from "@/lib/agents/config";
import { jsonError } from "@/lib/instagram/api";
import { SCHEDULER_SETUP_MESSAGE, hubUrl, readScheduler } from "@/lib/instagram/scheduler";
import { nameFromEmail } from "@/lib/instagram/store";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const EVERY_MINUTES = 1;

/** A Postgres error as a sentence the page can show, without raw SQL. */
function explain(error: { code?: string; message?: string } | null): string {
  const msg = error?.message ?? "";
  if (error?.code === "PGRST202" || /instagram_scheduler_(enable|disable|status)/.test(msg)) return SCHEDULER_SETUP_MESSAGE;
  if (/schema "cron"|pg_cron|schema "net"|pg_net/i.test(msg)) {
    return "Supabase's pg_cron or pg_net extension isn't on. Turn both on in Supabase (Database, Extensions), then run migration 0014 again.";
  }
  if (/vault/i.test(msg)) return "Supabase Vault isn't available, so the secret can't be stored safely. Turn on the Vault extension in Supabase.";
  if (/https:\/\/your-domain|CRON_SECRET must|between 1 and 60/.test(msg)) return msg;
  return "Supabase refused to set up on-time publishing. Run migration 0014 again, then try once more.";
}

async function signedIn() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, user: data.user } : null;
}

/** Turns on on-time publishing: the pg_cron job calls this hub's publisher every minute. */
export async function POST(request: Request) {
  const who = await signedIn();
  if (!who) return jsonError(401, "Not signed in");
  const runs = scheduledRunsStatus();
  if (!runs.ready) return jsonError(503, `${runs.missing.join(" and ")} ${runs.missing.length > 1 ? "aren't" : "isn't"} set in Vercel yet.`, "cron");
  const admin = createAdminClient();
  if (!admin) return jsonError(503, "SUPABASE_SERVICE_ROLE_KEY isn't set in Vercel yet.", "cron");
  const state = await readScheduler(who.supabase);
  if (!state.migrated) return jsonError(503, SCHEDULER_SETUP_MESSAGE, "setup");
  const url = hubUrl(process.env, request.headers.get("origin") ?? new URL(request.url).origin);
  if (!url) return jsonError(400, "Open the hub on its https address (the live site, not a local copy) and try again, so Supabase knows where to call.");

  const { error } = await admin.rpc("instagram_scheduler_enable", { p_url: url, p_secret: process.env.CRON_SECRET!.trim(), p_every_minutes: EVERY_MINUTES });
  if (error) {
    console.error("[instagram] scheduler enable failed", error.code ?? "unknown");
    return jsonError(502, explain(error));
  }
  const at = new Date().toISOString();
  const { error: saveError } = await admin
    .from("instagram_scheduler")
    .upsert({ id: 1, enabled: true, every_minutes: EVERY_MINUTES, enabled_by_name: nameFromEmail(who.user.email), enabled_at: at, updated_at: at }, { onConflict: "id" });
  if (saveError) return jsonError(500, "The job is on, but its status couldn't be saved. Reload the page.");
  return NextResponse.json({ scheduler: await readScheduler(who.supabase), url });
}

/** Turns it off: back to the daily check (Publish now still works). */
export async function DELETE() {
  const who = await signedIn();
  if (!who) return jsonError(401, "Not signed in");
  const admin = createAdminClient();
  if (!admin) return jsonError(503, "SUPABASE_SERVICE_ROLE_KEY isn't set in Vercel yet.", "cron");
  const { error } = await admin.rpc("instagram_scheduler_disable");
  if (error) {
    console.error("[instagram] scheduler disable failed", error.code ?? "unknown");
    return jsonError(502, explain(error));
  }
  const at = new Date().toISOString();
  await admin.from("instagram_scheduler").upsert({ id: 1, enabled: false, every_minutes: null, updated_at: at }, { onConflict: "id" });
  return NextResponse.json({ scheduler: await readScheduler(who.supabase) });
}
