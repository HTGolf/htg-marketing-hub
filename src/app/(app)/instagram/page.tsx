import { InstagramTabs } from "@/components/instagram/instagram-tabs";
import { NewPostButton } from "@/components/instagram/new-post-button";
import { PostList } from "@/components/instagram/post-list";
import { toConnectionView } from "@/components/instagram/shared";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { instagramConnection } from "@/lib/instagram/graph";
import { INSTAGRAM_SETUP_MESSAGE, InstagramMissingError, itemTitleMap, listPosts, loadMedia, toPostViews } from "@/lib/instagram/store";
import { schedulingView } from "@/lib/instagram/scheduler";
import { formatTeamDateTime, nextDailyCheck, withinPhrase } from "@/lib/instagram/time";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Instagram" };

/** Saved posts and the connection state. Opening this page never calls a model. */
async function load() {
  const supabase = await createClient();
  try {
    const posts = await listPosts(supabase);
    const [media, titles] = await Promise.all([loadMedia(supabase, posts.map((p) => p.id)), itemTitleMap(supabase, posts.map((p) => p.item_id))]);
    return { ok: true as const, posts: await toPostViews(supabase, posts, media, titles) };
  } catch (e) {
    if (e instanceof InstagramMissingError) return { ok: false as const, missing: true };
    console.error("[instagram] page load failed", e instanceof Error ? e.name : typeof e);
    return { ok: false as const, missing: false };
  }
}

export default async function InstagramPage() {
  const [data, conn, runs] = await Promise.all([load(), instagramConnection(), createClient().then((db) => schedulingView(db))]);
  const connection = toConnectionView(conn);
  const every = runs.everyMinutes;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Instagram"
        title="Instagram posts"
        description="Compose feed photos and carousels, see exactly how they will look in the feed and on the profile grid, then schedule them or publish now."
        actions={data.ok ? <NewPostButton /> : null}
      />
      <div className="-mb-1">
        <InstagramTabs current="/instagram" />
      </div>

      <div className="space-y-3">
        {connection.connected ? (
          <Banner tone="ok" role="status">
            <span data-testid="ig-connected">
              Connected to @{connection.username}
              {connection.quota ? ` · ${connection.quota.used} of ${connection.quota.total} API posts used in the last ${connection.quota.windowHours} hours` : ""}.
            </span>
          </Banner>
        ) : (
          <Banner tone="warn" role="status">
            <span data-testid="ig-not-connected">
              Instagram isn&apos;t connected: {connection.reason} Drafting and previews still work. See the README under &ldquo;Instagram&rdquo;.
            </span>
          </Banner>
        )}
        {!runs.ready ? (
          <Banner tone="info" role="status">
            <span data-testid="ig-schedule-off">
              Scheduling is off: {runs.missing.join(" and ")} {runs.missing.length > 1 ? "aren't" : "isn't"} set in Vercel. Publish now still works.
            </span>
          </Banner>
        ) : (
          <p className="text-[0.8125rem] text-muted" data-testid="ig-cadence">
            {every
              ? `Scheduled posts go out automatically within ${withinPhrase(every)} of their time.`
              : `Scheduled posts go out at the next daily check after their time (next: ${formatTeamDateTime(nextDailyCheck(new Date()))}, give or take an hour). Turn on on-time publishing on the Plan tab to post at the exact time.`}
            {runs.stale ? " On-time publishing is on but hasn't checked in lately: see the Plan tab." : ""}
          </p>
        )}
      </div>

      {!data.ok ? (
        <Banner tone="info" role="status">
          <span data-testid="ig-setup">{data.missing ? INSTAGRAM_SETUP_MESSAGE : "Instagram posts are unavailable right now. Please try again in a minute."}</span>
        </Banner>
      ) : (
        <PostList posts={data.posts} />
      )}
    </div>
  );
}
