/** Shared pieces of the Instagram API routes. Server only. */
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-route";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { InstagramMissingError, INSTAGRAM_SETUP_MESSAGE, getPost, itemTitleMap, loadMedia, nameFromEmail, savePlannedAt, toPostViews } from "./store";
import type { PostRow, PostStatus, PostView } from "./types";

export { jsonError };

/** Statuses in which the composer can change a post. Changing a scheduled post puts it back to draft. */
export const EDITABLE: PostStatus[] = ["draft", "scheduled", "failed"];

export type PostContext =
  | { ok: true; supabase: ServerSupabase; userId: string; userName: string | null; post: PostRow }
  | { ok: false; response: NextResponse };

/** Signed-in user and a post that exists. Every post route starts here. */
export async function requirePost(params: Promise<{ id: string }>): Promise<PostContext> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, response: jsonError(401, "Not signed in") };
  const { id } = await params;
  try {
    const post = await getPost(supabase, id);
    if (!post) return { ok: false, response: jsonError(404, "Post not found.") };
    return { ok: true, supabase, userId: auth.user.id, userName: nameFromEmail(auth.user.email), post };
  } catch (e) {
    return { ok: false, response: instagramErrorResponse(e, "load post") };
  }
}

export function instagramErrorResponse(e: unknown, where: string): NextResponse {
  if (e instanceof InstagramMissingError) return jsonError(503, INSTAGRAM_SETUP_MESSAGE, "setup");
  console.error(`[instagram] ${where} failed`, e instanceof Error ? e.name : typeof e);
  const message = e instanceof Error && e.message && /^[A-Z][^{}]*\.$/.test(e.message) ? e.message : "Something went wrong. Please try again.";
  return jsonError(500, message);
}

/** Any edit to a scheduled post: back to draft (the approval no longer matches). Refuses posts being published. */
export async function markEdited(db: ServerSupabase, post: PostRow): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  if (!EDITABLE.includes(post.status)) {
    return { ok: false, response: jsonError(409, post.status === "published" ? "This post is already on Instagram and can't be changed here." : "This post is being published right now.") };
  }
  if (post.status === "draft") return { ok: true };
  const { data } = await db
    .from("instagram_posts")
    .update({ status: "draft", scheduled_at: null, scheduled_by: null, scheduled_by_name: null, approved_hash: null, error: null })
    .eq("id", post.id)
    .in("status", ["scheduled", "failed"])
    .select("id");
  if (!data?.length) return { ok: false, response: jsonError(409, "This post changed in the meantime. Reload to see where it is.") };
  // Still planned for the day it was scheduled for, so it stays on the planner.
  if (post.status === "scheduled" && post.scheduled_at) await savePlannedAt(db, post.id, post.scheduled_at);
  return { ok: true };
}

export async function postView(db: ServerSupabase, id: string): Promise<PostView | null> {
  const post = await getPost(db, id);
  if (!post) return null;
  const [media, titles] = await Promise.all([loadMedia(db, [post.id]), itemTitleMap(db, [post.item_id])]);
  return (await toPostViews(db, [post], media, titles))[0] ?? null;
}
