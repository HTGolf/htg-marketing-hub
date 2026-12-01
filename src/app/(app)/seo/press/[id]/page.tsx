import Link from "next/link";
import { notFound } from "next/navigation";
import { BacklinkTracker } from "@/components/seo/backlink-tracker";
import { DeletePressButton } from "@/components/seo/delete-press";
import { PressEditor } from "@/components/seo/press-editor";
import { SeoTabs } from "@/components/seo/seo-tabs";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { isAiConfigured } from "@/lib/ai/run";
import { readSeoConfig } from "@/lib/seo/config";
import { getPress } from "@/lib/seo/press-data";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Press release · SEO" };

function shortTitle(s: string) {
  return s.length > 60 ? `${s.slice(0, 60).replace(/\s+\S*$/, "")}…` : s;
}

/** Shows the saved release. The AI runs only from the "Draft with AI" button. */
export default async function PressReleasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const loaded = await getPress(supabase, id);
  if (!loaded.ok) {
    return (
      <div>
        <PageHeader eyebrow="SEO" title="Press release" />
        <SeoTabs current="/seo/press" />
        <Banner tone={loaded.missing ? "info" : "error"}>{loaded.message}</Banner>
      </div>
    );
  }
  if (!loaded.data) notFound();
  const { release, backlinks } = loaded.data;
  let itemTitle: string | null = null;
  if (release.item_id) {
    const { data } = await supabase.from("marketing_items").select("title").eq("id", release.item_id).maybeSingle();
    itemTitle = (data?.title as string | undefined) ?? null;
  }
  const siteReady = readSeoConfig().ok;

  return (
    <div>
      <Link href="/seo/press" className="link-arrow mb-4">
        <ArrowLeftIcon size={15} />
        All releases
      </Link>
      <PageHeader eyebrow="Press release" title={shortTitle(release.headline || release.topic || "Untitled release")} actions={<DeletePressButton id={release.id} />} />
      <SeoTabs current="/seo/press" />
      <div className="space-y-10">
        <PressEditor release={release} itemTitle={itemTitle} aiReady={isAiConfigured()} siteReady={siteReady} />
        <BacklinkTracker release={release} backlinks={backlinks} siteReady={siteReady} />
      </div>
    </div>
  );
}
