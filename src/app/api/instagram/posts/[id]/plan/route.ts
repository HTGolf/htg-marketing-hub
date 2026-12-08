import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, instagramErrorResponse, postView, requirePost } from "@/lib/instagram/api";
import { checkSlot } from "@/lib/instagram/plan";
import { savePlannedAt } from "@/lib/instagram/store";

const PLAN_SETUP = "Planning days needs migration 0014 (instagram planner) in Supabase.";

const bodySchema = z.union([
  z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
    time: z.string().regex(/^\d{2}:\d{2}$/, "Choose a time"),
  }),
  z.object({ clear: z.literal(true) }),
]);

/**
 * Puts a post on a day of the planner (drag and drop, or the composer's "Planned for").
 * - A draft or failed post: its planned day and time; nothing is approved and nothing goes out.
 * - A scheduled post: moves its publishing time. What goes out is unchanged (same images and caption, same approval
 *   hash), so it stays approved by the same person; the conditional update refuses it once publishing has started.
 */
export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requirePost(ctx.params);
  if (!c.ok) return c.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  const status = c.post.status;
  if (status === "published") return jsonError(409, "This post is already on Instagram.");
  if (status === "publishing") return jsonError(409, "Too late: this post is being published right now.");

  try {
    if ("clear" in parsed.data) {
      if (status === "scheduled") return jsonError(409, "Unschedule the post first to take it off the calendar.");
      if (!(await savePlannedAt(c.supabase, c.post.id, null))) return jsonError(503, PLAN_SETUP, "setup");
      return NextResponse.json({ post: await postView(c.supabase, c.post.id) });
    }

    const { date, time } = parsed.data;
    const check = checkSlot(date, time, status === "scheduled" ? "schedule" : "plan");
    if (!check.ok) return jsonError(400, check.error);
    const at = check.at.toISOString();

    if (status === "scheduled") {
      const { data, error } = await c.supabase
        .from("instagram_posts")
        .update({ scheduled_at: at, updated_at: new Date().toISOString() })
        .eq("id", c.post.id)
        .eq("status", "scheduled")
        .eq("approved_hash", c.post.approved_hash ?? "")
        .select("id");
      if (error) return jsonError(500, "Couldn't move the post.");
      if (!data?.length) return jsonError(409, "This post changed in the meantime. Reload the page.");
      await savePlannedAt(c.supabase, c.post.id, at);
    } else if (!(await savePlannedAt(c.supabase, c.post.id, at))) {
      return jsonError(503, PLAN_SETUP, "setup");
    }
    return NextResponse.json({ post: await postView(c.supabase, c.post.id) });
  } catch (e) {
    return instagramErrorResponse(e, "plan");
  }
}
