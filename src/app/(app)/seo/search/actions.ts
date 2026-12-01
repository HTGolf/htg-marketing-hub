"use server";

import { revalidatePath, updateTag } from "next/cache";
import { GSC_CACHE_TAG } from "@/lib/seo/search-console-load";
import { requireUser } from "@/lib/supabase/server";

/** Refresh: drops the cached Search Console numbers so the page asks Google again. */
export async function refreshSearchConsole(): Promise<void> {
  await requireUser();
  updateTag(GSC_CACHE_TAG);
  revalidatePath("/seo/search");
}
