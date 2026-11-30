"use client";

import Link from "next/link";
import { useState } from "react";
import { deleteConversation } from "@/app/(app)/assistant/actions";
import { PlusIcon, TrashIcon } from "@/components/ui/icons";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ConversationSummary } from "./chat";

/** The user's own chats, most recent first. Delete asks for a confirm in place. */
export function ConversationList({
  conversations,
  activeId,
  onNavigate,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  onNavigate?: () => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <nav aria-label="Chats" className="flex flex-col gap-3">
      <Link href="/assistant" className="btn-ghost btn-sm w-full" onClick={onNavigate}>
        <PlusIcon size={16} />
        New chat
      </Link>
      {conversations.length === 0 ? (
        <p className="px-1 text-[0.8125rem] text-muted">Your chats will show up here.</p>
      ) : (
        <ul className="flex flex-col gap-0.5" data-testid="conversation-list">
          {conversations.map((c) => {
            const active = c.id === activeId;
            return (
              <li key={c.id} className="group relative">
                {confirming === c.id ? (
                  <form
                    action={deleteConversation}
                    role="alertdialog"
                    aria-label={`Delete chat: ${c.title}`}
                    className="rounded-md border border-line-strong bg-paper px-3 py-2.5"
                    data-testid="delete-confirm"
                  >
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="active" value={active ? "1" : "0"} />
                    <p className="text-[0.8125rem] text-ink">
                      Delete <span className="font-semibold">{c.title}</span>? This cannot be undone.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="btn-ghost btn-sm flex-1" onClick={() => setConfirming(null)} autoFocus>
                        Keep
                      </button>
                      <SubmitButton className="btn-primary btn-sm flex-1" pendingText="Deleting…">
                        Yes, delete
                      </SubmitButton>
                    </div>
                  </form>
                ) : (
                  <>
                    <Link
                      href={`/assistant?c=${c.id}`}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={`relative block rounded-md py-2 pr-9 pl-3 text-[0.875rem] transition-colors ${
                        active ? "bg-surface font-medium text-ink" : "text-ink-2 hover:bg-surface/70 hover:text-ink"
                      }`}
                    >
                      <span aria-hidden className={`absolute top-2 bottom-2 left-0 w-[2px] rounded-full ${active ? "bg-brand" : ""}`} />
                      <span className="block truncate">{c.title}</span>
                      <span className="block text-[0.75rem] font-normal text-muted">{c.when}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => setConfirming(c.id)}
                      className={`absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-paper hover:text-brand-strong focus-visible:opacity-100 ${
                        active ? "opacity-100" : "opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                      }`}
                      aria-label={`Delete chat: ${c.title}`}
                    >
                      <TrashIcon size={16} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
