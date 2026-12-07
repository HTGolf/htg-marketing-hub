import { InstagramTabs } from "@/components/instagram/instagram-tabs";
import { PlanBoard } from "@/components/instagram/plan-board";
import { SchedulerPanel } from "@/components/instagram/scheduler-panel";
import { toConnectionView } from "@/components/instagram/shared";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { monthKey, parseMonthParam } from "@/lib/calendar";
import { instagramConnection } from "@/lib/instagram/graph";
import { schedulingView } from "@/lib/instagram/scheduler";
import { INSTAGRAM_SETUP_MESSAGE, InstagramMissingError, itemTitleMap, listPosts, loadMedia, toPostViews } from "@/lib/instagram/store";
import { teamDate } from "@/lib/instagram/time";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Plan Instagram posts" };

/** The planner: every post on its day, drafts waiting for a day, the upcoming grid and the publishing schedule. Never calls a model. */
export default async function InstagramPlanPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const today = teamDate(new Date());
  const ym = parseMonthParam(month, today);
  const supabase = await createClient();

  let data: { ok: true; posts: Awaited<ReturnType<typeof toPostViews>> } | { ok: false; missing: boolean };
  try {
    const posts = await listPosts(supabase);
    const [media, titles] = await Promise.all([loadMedia(supabase, posts.map((p) => p.id)), itemTitleMap(supabase, posts.map((p) => p.item_id))]);
    data = { ok: true, posts: await toPostViews(supabase, posts, media, titles) };
  } catch (e) {
    if (!(e instanceof InstagramMissingError)) console.error("[instagram] plan load failed", e instanceof Error ? e.name : typeof e);
    data = { ok: false, missing: e instanceof InstagramMissingError };
  }
  const [conn, sched] = await Promise.all([instagramConnection(), schedulingView(supabase)]);
  const connection = toConnectionView(conn);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Instagram"
        title="Plan posts"
        description="Put posts on the days they should go out, drag them to move them, and see how the profile will look. Scheduled posts publish on their own at their time."
      />
      <div className="-mb-1">
        <InstagramTabs current="/instagram/plan" />
      </div>

      <SchedulerPanel scheduling={sched} now={new Date().toISOString()} />

      {!data.ok ? (
        <Banner tone="info" role="status">
          <span data-testid="ig-setup">{data.missing ? INSTAGRAM_SETUP_MESSAGE : "Instagram posts are unavailable right now. Please try again in a minute."}</span>
        </Banner>
      ) : (
        <PlanBoard
          posts={data.posts}
          month={monthKey(ym)}
          today={today}
          planning={sched.state.migrated}
          username={connection.username}
        />
      )}
    </div>
  );
}
