import Link from "next/link";
import { notFound } from "next/navigation";
import { Composer } from "@/components/instagram/composer";
import { toConnectionView } from "@/components/instagram/shared";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { scheduledRunsStatus } from "@/lib/agents/config";
import { postView } from "@/lib/instagram/api";
import { instagramConnection } from "@/lib/instagram/graph";
import { INSTAGRAM_SETUP_MESSAGE, InstagramMissingError } from "@/lib/instagram/store";
import { checkEveryMinutes } from "@/lib/instagram/time";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Instagram post" };

export default async function InstagramPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  let post;
  try {
    post = await postView(supabase, id);
  } catch (e) {
    if (e instanceof InstagramMissingError) {
      return (
        <div>
          <PageHeader title="Instagram post" />
          <Banner tone="info" role="status">
            <span data-testid="ig-setup">{INSTAGRAM_SETUP_MESSAGE}</span>
          </Banner>
        </div>
      );
    }
    throw e;
  }
  if (!post) notFound();
  const [conn, { data: items }] = await Promise.all([
    instagramConnection(),
    supabase.from("marketing_items").select("id,title").order("title", { ascending: true }).limit(500),
  ]);
  const runs = scheduledRunsStatus();

  return (
    <div>
      <Link href="/instagram" className="link-arrow mb-4">
        <ArrowLeftIcon size={15} />
        All posts
      </Link>
      <PageHeader eyebrow="Instagram" title={post.status === "published" ? "Published post" : "Compose post"} />
      <Composer
        initial={post}
        items={(items ?? []) as { id: string; title: string }[]}
        connection={toConnectionView(conn)}
        scheduling={{ ready: runs.ready, missing: runs.missing, everyMinutes: checkEveryMinutes() }}
      />
    </div>
  );
}
