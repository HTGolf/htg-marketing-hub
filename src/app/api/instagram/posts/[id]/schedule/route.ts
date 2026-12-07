import { NextResponse } from "next/server";
import { z } from "zod";
import { scheduledRunsStatus } from "@/lib/agents/config";
import { EDITABLE, instagramErrorResponse, jsonError, postView, requirePost } from "@/lib/instagram/api";
import { postProblems } from "@/lib/instagram/rules";
import { resolveAccount } from "@/lib/instagram/service";
import { approvalHash, ensureFinals, loadMedia, savePlannedAt } from "@/lib/instagram/store";
import { zonedToUtc } from "@/lib/instagram/time";

export const maxDuration = 60;

const bodySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Choose a time"),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * Schedules the post for a time in the team's zone. Only a signed-in person can do this, and it records who
 * approved it and exactly what they approved (the hash of the rendered images, ratio and caption).
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  if (!EDITABLE.includes(c.post.status)) return jsonError(409, "This post can't be scheduled now.");
  const at = zonedToUtc(parsed.data.date, parsed.data.time);
  if (!at) return jsonError(400, "That date and time don't exist in Los Angeles time.");
  if (at.getTime() < Date.now() + 60_000) return jsonError(400, "Choose a time in the future.");
  if (at.getTime() > Date.now() + 366 * 86_400_000) return jsonError(400, "Choose a time within the next year.");

  const runs = scheduledRunsStatus();
  if (!runs.ready) return jsonError(503, `Scheduled posts can't go out: ${runs.missing.join(" and ")} ${runs.missing.length > 1 ? "aren't" : "isn't"} set in Vercel. Publish now still works.`, "cron");
  const account = await resolveAccount();
  if (!account.ok) return jsonError(503, account.reason, "not_connected");

  try {
    const rows = (await loadMedia(c.supabase, [c.post.id])).get(c.post.id) ?? [];
    const problems = postProblems({ format: c.post.format, caption: c.post.caption, media: rows });
    if (problems.length) return jsonError(422, problems.join(" "));
    const media = await ensureFinals(c.supabase, c.post, rows);
    const hash = approvalHash(c.post, media);
    if (hash !== parsed.data.hash) return jsonError(409, "The post changed since the preview was made. Look at it again before scheduling.", "changed");
    const { data, error } = await c.supabase
      .from("instagram_posts")
      .update({
        status: "scheduled",
        scheduled_at: at.toISOString(),
        scheduled_by: c.userId,
        scheduled_by_name: c.userName,
        approved_hash: hash,
        error: null,
      })
      .eq("id", c.post.id)
      .in("status", EDITABLE)
      .select("id");
    if (error) return jsonError(500, "Couldn't schedule the post.");
    if (!data?.length) return jsonError(409, "This post changed in the meantime. Reload the page.");
    // The planner keeps the day if the post is unscheduled later (best effort before migration 0014).
    await savePlannedAt(c.supabase, c.post.id, at.toISOString());
    return NextResponse.json({ post: await postView(c.supabase, c.post.id) });
  } catch (e) {
    return instagramErrorResponse(e, "schedule");
  }
}

/** Unschedules: back to draft, still planned for the same day and time. */
export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  try {
    const { data } = await c.supabase
      .from("instagram_posts")
      .update({ status: "draft", scheduled_at: null, scheduled_by: null, scheduled_by_name: null, approved_hash: null })
      .eq("id", c.post.id)
      .eq("status", "scheduled")
      .select("id");
    if (!data?.length) return jsonError(409, c.post.status === "publishing" ? "Too late: this post is being published right now." : "This post isn't scheduled.");
    // It stays on the planner on the same day, as a draft.
    if (c.post.scheduled_at) await savePlannedAt(c.supabase, c.post.id, c.post.scheduled_at);
    return NextResponse.json({ post: await postView(c.supabase, c.post.id) });
  } catch (e) {
    return instagramErrorResponse(e, "unschedule");
  }
}
