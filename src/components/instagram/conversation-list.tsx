import Link from "next/link";
import { replyWindow, windowLeft, type ConversationSummary } from "@/lib/instagram/inbox-parse";
import { formatTeamDateTime } from "@/lib/instagram/time";

/** The reply window as a chip; the word carries the meaning, the colour adds to it. */
export function WindowChip({ lastCustomerAt, now }: { lastCustomerAt: string | null; now: number }) {
  // The list reads only the last few messages; when none is from the customer, the thread view checks more.
  if (!lastCustomerAt) {
    return (
      <span className="chip" data-tone="neutral" data-testid="window-chip" data-open="unknown">
        Open to check the reply window
      </span>
    );
  }
  const w = replyWindow(lastCustomerAt, now);
  if (w.open) {
    return (
      <span className="chip" data-tone="good" data-testid="window-chip" data-open="true">
        Can reply · {windowLeft(w.closesAt, now)}
      </span>
    );
  }
  return (
    <span className="chip" data-tone="warn" data-testid="window-chip" data-open="false">
      Outside 24-hour window
    </span>
  );
}

/** Conversations, newest first. Each opens its thread; the open one is marked. */
export function ConversationList({ conversations, selectedId, now }: { conversations: ConversationSummary[]; selectedId: string | null; now: number }) {
  if (!conversations.length) {
    return (
      <p className="card px-5 py-4 text-[0.875rem] text-muted" data-testid="inbox-empty">
        No conversations yet. Messages people send to the account show up here (requests older than 30 days aren&apos;t included).
      </p>
    );
  }
  return (
    <ul className="card divide-y divide-line overflow-hidden" data-testid="conversation-list">
      {conversations.map((c) => {
        const current = c.id === selectedId;
        const snippet = c.last ? (c.last.text ? c.last.text : "Sent an attachment") : "No messages";
        return (
          <li key={c.id}>
            <Link
              href={`/instagram/inbox?thread=${encodeURIComponent(c.id)}`}
              className={`block px-4 py-3 transition-colors hover:bg-panel-2 ${current ? "bg-panel-2" : ""}`}
              aria-current={current ? "page" : undefined}
              data-testid="conversation"
              data-username={c.username}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[0.9375rem] font-semibold text-fg">@{c.username}</span>
                <span className="shrink-0 text-[0.75rem] text-muted">{c.updatedAt ? formatTeamDateTime(c.updatedAt) : ""}</span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[0.8125rem] leading-snug break-words text-fg-2">
                {c.last?.fromMe ? <span className="text-muted">You: </span> : null}
                {snippet}
              </p>
              <div className="mt-1.5">
                <WindowChip lastCustomerAt={c.lastCustomerAt} now={now} />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
