import Link from "next/link";
import { notFound } from "next/navigation";
import { ItemWorkspace } from "@/components/item-workspace";
import { createClient } from "@/lib/supabase/server";
import type { MarketingItem } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: item } = await supabase
    .from("marketing_items")
    .select("*")
    .eq("id", id)
    .maybeSingle<MarketingItem>();
  if (!item) notFound();
  return (
    <div className="space-y-4">
      <Link href="/items" className="text-sm font-medium text-muted hover:text-brand">
        Back to items
      </Link>
      <ItemWorkspace initialItem={item} />
    </div>
  );
}
