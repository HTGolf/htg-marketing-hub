import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ItemWorkspace } from "@/components/item/item-workspace";
import { todayIso } from "@/lib/format";
import { IMAGES_NOT_CONNECTED_MESSAGE, isImageGenerationConfigured } from "@/lib/images";
import { PHOTOS_SETUP_MESSAGE, listPhotos } from "@/lib/photos-data";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { getSuggestionState } from "@/lib/suggestions";
import { itemInput } from "@/lib/suggestions/scopes/item";
import { createClient } from "@/lib/supabase/server";
import type { MarketingItem } from "@/lib/types";

export const dynamic = "force-dynamic";

const loadItem = cache(async (id: string) => {
  const supabase = await createClient();
  const { data } = await supabase.from("marketing_items").select("*").eq("id", id).maybeSingle<MarketingItem>();
  return data;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const item = await loadItem(id);
  return { title: item?.title ?? "Item" };
}

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = await loadItem(id);
  if (!item) notFound();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id ?? null;
  // Saved suggestions only: reading the table and comparing hashes never calls a model.
  const [photos, suggestions] = await Promise.all([
    listPhotos(supabase, item.id, userId),
    getSuggestionState(supabase, "item", item.id, { userId, input: itemInput(item) }),
  ]);
  return (
    <ItemWorkspace
      initialItem={item}
      today={todayIso()}
      photos={photos.ok ? photos : { ...photos, message: photos.missing ? PHOTOS_SETUP_MESSAGE : photos.message }}
      imagesConfigured={isImageGenerationConfigured()}
      imagesNotConnectedMessage={IMAGES_NOT_CONNECTED_MESSAGE}
      suggestions={suggestions}
      aiConfigured={isAiConfigured()}
      aiNotConnectedMessage={AI_NOT_CONNECTED_MESSAGE}
    />
  );
}
