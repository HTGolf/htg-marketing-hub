import { NextResponse } from "next/server";
import { z } from "zod";
import { instagramErrorResponse, jsonError } from "@/lib/instagram/api";
import { checkSlot } from "@/lib/instagram/plan";
import { InstagramMissingError, isMissingInstagramTable, nameFromEmail, savePlannedAt } from "@/lib/instagram/store";
import { createClient } from "@/lib/supabase/server";

const bodySchema = z.object({
  itemId: z.guid().nullish(),
  // Started from a day on the planner: the draft is planned for that day and time.
  plannedFor: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) }).nullish(),
});

/** Starts a new draft (optionally linked to an item, optionally planned for a day) and returns its id; the composer opens it. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return jsonError(401, "Not signed in");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  let plannedAt: string | null = null;
  if (parsed.data.plannedFor) {
    const check = checkSlot(parsed.data.plannedFor.date, parsed.data.plannedFor.time, "plan");
    if (!check.ok) return jsonError(400, check.error);
    plannedAt = check.at.toISOString();
  }
  try {
    let itemId = parsed.data.itemId ?? null;
    if (itemId) {
      const { data } = await supabase.from("marketing_items").select("id").eq("id", itemId).maybeSingle();
      if (!data) itemId = null;
    }
    const { data, error } = await supabase
      .from("instagram_posts")
      .insert({ item_id: itemId, created_by_name: nameFromEmail(auth.user.email) })
      .select("id")
      .single();
    if (error || !data) {
      if (isMissingInstagramTable(error)) throw new InstagramMissingError();
      return jsonError(500, "Couldn't start a new post.");
    }
    // Before migration 0014 the draft is still made, just without a day.
    const planned = plannedAt ? await savePlannedAt(supabase, String(data.id), plannedAt) : false;
    return NextResponse.json({ id: String(data.id), planned });
  } catch (e) {
    return instagramErrorResponse(e, "create post");
  }
}
