import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ItemWorkspace } from "@/components/item/item-workspace";
import { todayIso } from "@/lib/format";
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
  return <ItemWorkspace initialItem={item} today={todayIso()} />;
}
