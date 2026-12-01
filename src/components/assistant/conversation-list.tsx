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
      <Link href="/assistant" className="btn-secondary btn-sm w-full" onClick={onNavigate}>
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
                    className="rounded-lg border border-line-strong bg-surface-2 px-3 py-3 shadow-pop"
                    data-testid="delete-confirm"
                  >
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="active" value={active ? "1" : "0"} />
                    <p className="text-[0.8125rem] text-fg">
                      Delete <span className="font-semibold">{c.title}</span>? This cannot be undone.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="btn-ghost btn-sm flex-1" onClick={() => setConfirming(null)} autoFocus>
                        Keep
                      </button>
                      <SubmitButton className="btn-danger btn-sm flex-1" pendingText="Deleting…">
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
                      className={`relative block rounded-md py-2.5 pr-10 pl-3.5 text-[0.875rem] transition-colors duration-150 ${
                        active ? "bg-panel-hi font-medium text-fg shadow-[inset_0_0_0_1px_var(--line-strong)]" : "text-fg-2 hover:bg-panel-2 hover:text-fg"
                      }`}
                    >
                      <span
                        aria-hidden
                        className={`absolute top-2.5 bottom-2.5 left-0 w-[2px] rounded-full ${active ? "bg-brand-hi shadow-[0_0_8px_var(--brand-glow)]" : ""}`}
                      />
                      <span className="block truncate">{c.title}</span>
                      <span className="block text-[0.75rem] font-normal text-muted">{c.when}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => setConfirming(c.id)}
                      className={`absolute top-1/2 right-1 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-2 hover:text-bad focus-visible:opacity-100 ${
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
