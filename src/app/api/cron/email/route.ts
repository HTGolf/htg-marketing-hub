import { drainFeedback } from "@/lib/email/feedback";
import { isAuthorizedCron } from "@/lib/agents/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailSetup, deliver, type Job } from "@/lib/email/server";
import { draftSchema, problem } from "@/lib/email/model";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  if (!isAuthorizedCron(req.headers.get("authorization"), process.env.CRON_SECRET))
    return new Response(null, { status: 401 });
  const db = createAdminClient();
  if (!db || !emailSetup("").live) return new Response(null, { status: 503 });
  let processed = 0;
  const end = Date.now() + 40000;
  let feedback = 0;
  try {
    feedback = await drainFeedback(db, Date.now() + 15000);
  } catch {
    // Do not send into a broken suppression pipeline.
    return new Response(null, { status: 503 });
  }
  const interval = Math.ceil(1000 / Math.min(10, Math.max(1, Number(process.env.EMAIL_SEND_RATE) || 2)));
  while (Date.now() < end) {
    const start = Date.now();
    const { data, error } = await db.rpc("email_claim_ses");
    if (error) return new Response(null, { status: 503 });
    if (!data) break;
    const job = data as Job;
    const draft = draftSchema.safeParse(job.draft);
    try {
      const receipt = draft.success && !problem(draft.data) ? await deliver(job) : null;
      const saved = await db
        .from("email_deliveries")
        .update({ state: receipt ? "accepted" : "failed", provider_id: receipt })
        .eq("id", job.id)
        .eq("state", "sending")
        .select("id")
        .single();
      if (saved.error || !receipt) return new Response(null, { status: 502 });
    } catch {
      // SES might already have accepted this message. Do not retry an ambiguous result.
      await db.from("email_deliveries").update({ state: "failed" }).eq("id", job.id).eq("state", "sending");
      return new Response(null, { status: 503 });
    }
    processed++;
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, interval - (Date.now() - start))));
  }
  return Response.json({ processed, feedback });
}
