"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";

/** Deletes one of the signed-in user's own chats (its messages go with it). */
export async function deleteConversation(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!z.guid().safeParse(id).success) return;
  await supabase.from("assistant_conversations").delete().eq("id", id).eq("user_id", user.id);
  revalidatePath("/assistant");
  if (formData.get("active") === "1") redirect("/assistant");
}
