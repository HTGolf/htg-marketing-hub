"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { insertItem } from "@/lib/items-data";
import { observation, experiment } from "@/lib/studio/research";
import { recentVideos } from "@/lib/studio/youtube";
import { todayIso } from "@/lib/format";

export async function writeObservation(id: string | null, input: unknown) {
  const { supabase } = await requireUser();
  if (id !== null && !z.guid().safeParse(id).success) return { error: "Invalid record." };
  if (input === null && id) {
    const { error } = await supabase.from("studio_research").delete().eq("id", id);
    if (error) return { error: "Could not remove the observation." };
  } else {
    const parsed = observation.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid entry." };
    if (parsed.data.observed > todayIso()) return { error: "Choose today or an earlier date." };
    const table = supabase.from("studio_research");
    const row = { data: parsed.data };
    const { error } = await (id ? table.update(row).eq("id", id) : table.insert(row)).select("id").single();
    if (error) return { error: "Could not save the observation. Check access and migration 0015." };
  }
  revalidatePath("/studio/competitors");
  return {};
}
export async function makeItem(input: unknown) {
  const { supabase } = await requireUser();
  const parsed = observation.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Check your reference fields." };
  const result = await insertItem(supabase, experiment(parsed.data));
  if (result.ok) revalidatePath("/items");
  return result;
}
export async function lookup(handle: string) {
  await requireUser();
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return { error: "Set YOUTUBE_API_KEY to use channel lookup." };
  if (
    !z
      .string()
      .regex(/^@?[\p{L}\p{N}._-]{1,40}$/u)
      .safeParse(handle)
  )
    return { error: "Enter a channel handle such as @CallawayGolf." };
  try {
    const videos = await recentVideos(handle, key);
    return videos.length ? { videos } : { error: "No public uploads found. Check the channel handle." };
  } catch {
    return { error: "YouTube is unavailable. Check the API key, quota and connection." };
  }
}
