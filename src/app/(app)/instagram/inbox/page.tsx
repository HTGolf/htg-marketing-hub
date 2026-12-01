import Link from "next/link";
import { ConversationList } from "@/components/instagram/conversation-list";
import { RefreshBar } from "@/components/instagram/inbox-shared";
import { InboxTabs, InstagramTabs } from "@/components/instagram/instagram-tabs";
import { ThreadView } from "@/components/instagram/thread-view";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { INBOX_CACHE_SECONDS, inboxAccount, loadConversations, loadThread } from "@/lib/instagram/inbox";
import { conversationIdSchema, replyWindow } from "@/lib/instagram/inbox-parse";
import { INBOX_SETUP_MESSAGE, outboxReady, recentOutbox } from "@/lib/instagram/outbox";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inbox · Instagram" };

/**
 * Direct messages, read live from Meta through a short cache (nothing is saved). Opening this page never calls a
 * model and never sends anything.
 */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ thread?: string }> }) {
  const { thread: rawThread } = await searchParams;
  const threadId = rawThread && conversationIdSchema.safeParse(rawThread).success ? rawThread : null;
  const supabase = await createClient();
  const [account, ready] = await Promise.all([inboxAccount(), outboxReady(supabase)]);
  const conversations = account.ok ? await loadConversations(account) : null;
  const thread = account.ok && threadId && conversations?.ok ? await loadThread(account, threadId) : null;
  const sent = thread?.ok ? await recentOutbox(supabase, [thread.data.id]) : [];
  const sentBy = Object.fromEntries(sent.filter((r) => r.status === "sent" && r.external_id).map((r) => [r.external_id as string, r.sent_by_name ?? "a teammate"]));
  // The moment the data was read: the window chips and the thread agree with what was read.
  const now = Date.parse((thread?.ok ? thread.fetchedAt : conversations?.ok ? conversations.fetchedAt : null) ?? "") || 0;
  const fetchedAt = thread?.ok ? thread.fetchedAt : conversations?.ok ? conversations.fetchedAt : null;

  return (
    <div>
      <PageHeader
        eyebrow="Instagram"
        title="Inbox"
        description="Direct messages and comments on recent posts, read live from Instagram. Replies go out only when someone presses Send."
      />
      <InstagramTabs current="/instagram/inbox" />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <InboxTabs current="/instagram/inbox" />
        {account.ok && conversations?.ok ? <RefreshBar fetchedAt={fetchedAt} cacheSeconds={INBOX_CACHE_SECONDS} /> : null}
      </div>

      {!account.ok ? (
        <Banner tone="warn" role="status">
          <span data-testid="inbox-not-connected">Instagram isn&apos;t connected: {account.reason} See the README under &ldquo;Instagram inbox&rdquo;.</span>
        </Banner>
      ) : !conversations?.ok ? (
        <div className="space-y-3">
          <Banner tone="warn" role="status">
            <span data-testid="inbox-error">The messages couldn&apos;t be read: {conversations?.reason}</span>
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
          <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start">
            <div className={threadId ? "hidden lg:block" : ""}>
              <ConversationList conversations={conversations.data} selectedId={threadId} now={now} />
            </div>
            {threadId ? (
              <div className="min-w-0 space-y-3">
                <Link href="/instagram/inbox" className="link-arrow lg:hidden">
                  <ArrowLeftIcon size={15} />
                  All conversations
                </Link>
                {thread?.ok ? (
                  <ThreadView
                    thread={thread.data}
                    window={replyWindow(thread.data.lastCustomerAt, now)}
                    sentBy={sentBy}
                    setupMessage={ready ? null : INBOX_SETUP_MESSAGE}
                    aiReason={isAiConfigured() ? null : AI_NOT_CONNECTED_MESSAGE}
                  />
                ) : (
                  <Banner tone="warn" role="status">
                    <span data-testid="thread-error">{thread?.reason ?? "That conversation couldn't be read."}</span>
                  </Banner>
                )}
              </div>
            ) : (
              <p className="card hidden px-5 py-10 text-center text-[0.875rem] text-muted lg:block" data-testid="thread-placeholder">
                Pick a conversation to read it and reply.
              </p>
            )}
          </div>
          <p className="text-[0.75rem] text-muted">
            Shows the {conversations.data.length === 1 ? "only conversation" : `${conversations.data.length} most recent conversations`} and the last 20 messages of each.
            Instagram only allows replies within 24 hours of the customer&apos;s last message; older threads are answered in the Instagram app.
          </p>
        </div>
      )}
    </div>
  );
}
