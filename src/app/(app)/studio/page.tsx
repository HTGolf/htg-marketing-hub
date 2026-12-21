import { notFound } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { VideoEditor } from "@/components/studio/video-editor";

export const metadata = { title: "Video editor" };

export default async function Studio({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const { supabase, user } = await requireUser();
  const { item } = await searchParams;
  if (item && !z.guid().safeParse(item).success) notFound();
  const plan = item
    ? (
        await supabase
          .from("marketing_items")
          .select("id,title,idea")
          .eq("id", item)
          .maybeSingle<{ id: string; title: string; idea: string }>()
      ).data
    : null;
  if (item && !plan) notFound();
  const draftKey = user.id + ":" + (plan?.id ?? "standalone");
  return <VideoEditor key={draftKey} draftKey={draftKey} plan={plan} />;
}
