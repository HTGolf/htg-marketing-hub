"use client";

import { useRouter } from "next/navigation";
import { Banner } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { DM_MAX_BYTES, type ReplyWindow, type Thread } from "@/lib/instagram/inbox-parse";
import { formatTeamDateTime, formatTeamTime } from "@/lib/instagram/time";
import { ReplyBox, postInbox } from "./inbox-shared";

/** Who on the team sent a message from the hub, by Meta's message id (from instagram_outbox). */
export type SentBy = Record<string, string>;

/**
 * One conversation: the last 20 messages (Meta returns details for those only), the 24-hour reply window, and the
 * reply box. Sending is a click by the signed-in person; the server checks the window again before sending.
 */
export function ThreadView({
  thread,
  window: w,
  sentBy,
  setupMessage,
  aiReason,
}: {
  thread: Thread;
  window: ReplyWindow;
  sentBy: SentBy;
  setupMessage: string | null;
  aiReason: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const disabledReason = setupMessage ?? (w.open ? null : `Sending is off: ${w.reason}`);

  return (
    <section className="card flex min-w-0 flex-col" aria-labelledby="thread-title" data-testid="thread">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="thread-title" className="truncate text-[1.0625rem] font-semibold tracking-[-0.02em]">
          @{thread.username}
        </h2>
        <span className="text-[0.75rem] text-muted">Last {thread.messages.length} messages</span>
      </header>

      <ol className="flex flex-col gap-2.5 px-4 py-4 sm:px-5" data-testid="messages">
        {thread.messages.map((m) => (
          <li key={m.id} className={`flex max-w-[85%] flex-col ${m.fromMe ? "items-end self-end" : "items-start self-start"}`} data-testid="message" data-from={m.fromMe ? "us" : "customer"}>
            <p
              className={`rounded-lg border px-3 py-2 text-[0.9375rem] leading-snug break-words whitespace-pre-wrap ${
                m.fromMe ? "border-brand-line bg-brand-wash text-fg" : "border-line bg-panel-2 text-fg"
              } ${m.text ? "" : "text-muted italic"}`}
            >
              {m.text || "Sent an attachment, sticker or story reply. Open Instagram to see it."}
            </p>
            <span className="mt-0.5 text-[0.6875rem] text-muted">
              {m.at ? formatTeamDateTime(m.at) : ""}
              {m.fromMe && sentBy[m.id] ? ` · sent from the hub by ${sentBy[m.id]}` : ""}
            </span>
          </li>
        ))}
      </ol>

      <div className="space-y-3 border-t border-line px-4 py-4 sm:px-5">
        {w.open ? (
          <p className="text-[0.8125rem] text-fg-2" data-testid="window-open">
            You can reply until {formatTeamTime(w.closesAt)} ({formatTeamDateTime(w.closesAt)}), 24 hours after their last message.
          </p>
        ) : (
          <Banner tone="warn" role="status">
            <span data-testid="window-closed">
              <strong className="font-semibold">Outside Instagram&apos;s 24-hour reply window.</strong> {w.reason}
            </span>
          </Banner>
        )}
        <ReplyBox
          key={thread.id}
          testId="dm-reply"
          label={`Reply to @${thread.username}`}
          placeholder="Write a reply…"
          sendLabel="Send message"
          disabledReason={disabledReason}
          limit={{ max: DM_MAX_BYTES, unit: "bytes" }}
          draftBody={{ kind: "dm", conversationId: thread.id }}
          aiReason={aiReason}
          onSend={async (text, key) => {
            const result = await postInbox("/api/instagram/inbox/messages", { conversationId: thread.id, text, key });
            if (result.ok) {
              toast.success("Message sent");
              router.refresh();
            }
            return result;
          }}
        />
      </div>
    </section>
  );
}
