import { CommentsView } from "@/components/instagram/comments-view";
import { RefreshBar } from "@/components/instagram/inbox-shared";
import { InboxTabs, InstagramTabs } from "@/components/instagram/instagram-tabs";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { INBOX_CACHE_SECONDS, inboxAccount, loadComments } from "@/lib/instagram/inbox";
import { MEDIA_LIMIT } from "@/lib/instagram/inbox-parse";
import { INBOX_SETUP_MESSAGE, outboxReady, recentOutbox, type OutboxRow } from "@/lib/instagram/outbox";
import { formatTeamDateTime } from "@/lib/instagram/time";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Comments · Inbox · Instagram" };

const DID: Record<OutboxRow["kind"], string> = { dm: "Messaged", comment_reply: "Replied", comment_hide: "Hidden", comment_unhide: "Shown again" };

/** Comments on the most recent posts, read live from Meta through a short cache. Never calls a model on load. */
export default async function InboxCommentsPage() {
  const supabase = await createClient();
  const [account, ready] = await Promise.all([inboxAccount(), outboxReady(supabase)]);
  const loaded = account.ok ? await loadComments(account) : null;
  const ids = loaded?.ok ? loaded.data.flatMap((m) => m.comments.flatMap((c) => [c.id, ...c.replies.map((r) => r.id)])) : [];
  const rows = ready ? await recentOutbox(supabase, ids, 200) : [];
  const activity: Record<string, string> = {};
  // Newest first: keep the latest thing the team did to each comment.
  for (const r of rows) {
    if (r.status !== "sent" || activity[r.target_id]) continue;
    activity[r.target_id] = `${DID[r.kind]} from the hub by ${r.sent_by_name ?? "a teammate"}, ${formatTeamDateTime(r.created_at)}`;
  }

  return (
    <div>
      <PageHeader
        eyebrow="Instagram"
        title="Inbox"
        description="Direct messages and comments on recent posts, read live from Instagram. Replies go out only when someone presses Send."
      />
      <InstagramTabs current="/instagram/inbox" />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <InboxTabs current="/instagram/inbox/comments" />
        {loaded?.ok ? <RefreshBar fetchedAt={loaded.fetchedAt} cacheSeconds={INBOX_CACHE_SECONDS} /> : null}
      </div>

      {!account.ok ? (
        <Banner tone="warn" role="status">
          <span data-testid="inbox-not-connected">Instagram isn&apos;t connected: {account.reason} See the README under &ldquo;Instagram inbox&rdquo;.</span>
        </Banner>
      ) : !loaded?.ok ? (
        <div className="space-y-3">
          <Banner tone="warn" role="status">
            <span data-testid="inbox-error">The comments couldn&apos;t be read: {loaded?.reason}</span>
          </Banner>
          <RefreshBar fetchedAt={null} cacheSeconds={INBOX_CACHE_SECONDS} />
        </div>
      ) : (
        <div className="space-y-4">
          {!ready ? (
            <Banner tone="info" role="status">
              <span data-testid="inbox-setup">{INBOX_SETUP_MESSAGE}</span>
            </Banner>
          ) : null}
          <CommentsView
            media={loaded.data}
            activity={activity}
            setupMessage={ready ? null : INBOX_SETUP_MESSAGE}
            aiReason={isAiConfigured() ? null : AI_NOT_CONNECTED_MESSAGE}
          />
          <p className="text-[0.75rem] text-muted">
            The {MEDIA_LIMIT} most recent posts and up to 50 newest comments on each. Hide takes a comment off public view and Show puts it back; the
            account&apos;s own comments can&apos;t be hidden. Deleting is done in the Instagram app.
          </p>
        </div>
      )}
    </div>
  );
}
