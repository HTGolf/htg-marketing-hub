import { NextResponse } from "next/server";
import { z } from "zod";
import { instagramErrorResponse, jsonError } from "@/lib/instagram/api";
import { InstagramMissingError, isMissingInstagramTable, nameFromEmail } from "@/lib/instagram/store";
import { createClient } from "@/lib/supabase/server";

const bodySchema = z.object({ itemId: z.guid().nullish() });

/** Starts a new draft (optionally linked to an item) and returns its id; the composer opens it. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return jsonError(401, "Not signed in");
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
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
    return NextResponse.json({ id: String(data.id) });
  } catch (e) {
    return instagramErrorResponse(e, "create post");
  }
}
