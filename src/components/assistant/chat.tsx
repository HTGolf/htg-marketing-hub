"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChatIcon, CheckIcon, SendIcon, StopIcon } from "@/components/ui/icons";
import { readEvents } from "@/lib/assistant/sse";
import type { ChatItem, StreamEvent } from "@/lib/assistant/types";
import { Markdown } from "@/lib/markdown";
import { ApprovalCard } from "./approval-card";
import { ConversationList } from "./conversation-list";

export interface ConversationSummary {
  id: string;
  title: string;
  /** "Today", "Yesterday" or "Nov 28", worked out on the server. */
  when: string;
}

const STARTERS = [
  "How did ads do this week?",
  "What's left to plan for the junior sets shoot?",
  "Draft three hook ideas for a wedge ad",
  "What's on the calendar this month?",
];

/** What has streamed in so far, in order: text and the lookups between it. */
type Live = { kind: "text" | "activity"; text: string }[];

interface ChatError {
  message: string;
  code?: string;
}

function ActivityLine({ label, failed = false }: { label: string; failed?: boolean }) {
  return (
    <p className={`flex items-center gap-2 text-[0.8125rem] ${failed ? "text-brand-strong" : "text-muted"}`} data-testid="activity">
      <CheckIcon size={14} className="shrink-0" />
      {label}
      {failed ? " (didn't work)" : ""}
    </p>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end" data-testid="user-message">
      <p className="max-w-[85%] rounded-2xl rounded-br-md bg-surface-2 px-4 py-2.5 text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap text-ink">
        {text}
      </p>
    </div>
  );
}

function AssistantText({ text, live = false }: { text: string; live?: boolean }) {
  return (
    <div data-testid={live ? "assistant-live" : "assistant-message"} className="min-w-0">
      <Markdown source={text} shift={2} className="md md-chat" />
    </div>
  );
}

function Thinking() {
  return (
    <p role="status" className="flex items-center gap-1.5 py-1 text-muted" aria-label="The assistant is working">
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted/70" style={{ animationDelay: `${i * 180}ms` }} aria-hidden />
      ))}
    </p>
  );
}

function ErrorNote({ error }: { error: ChatError }) {
  return (
    <p role="alert" className="rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-sm leading-relaxed text-brand-strong" data-testid="chat-error">
      {error.message}
      {error.code === "spend_cap" ? (
        <>
          {" "}
          <Link href="/settings" className="font-semibold underline underline-offset-2">
            Open Settings
          </Link>
        </>
      ) : null}
    </p>
  );
}

export function AssistantChat({
  conversations,
  active,
  initialItems,
  notFound,
  aiConfigured,
  capReached,
}: {
  conversations: ConversationSummary[];
  active: { id: string; title: string } | null;
  initialItems: ChatItem[];
  notFound: boolean;
  aiConfigured: boolean;
  capReached: boolean;
}) {
  const router = useRouter();
  const serverId = active?.id ?? null;
  const [conversationId, setConversationId] = useState<string | null>(serverId);
  const [title, setTitle] = useState<string | null>(active?.title ?? null);
  const [items, setItems] = useState<ChatItem[]>(initialItems);
  const [lastServerId, setLastServerId] = useState<string | null>(serverId);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState<ChatError | null>(null);
  const [showChats, setShowChats] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const idRef = useRef<string | null>(serverId);

  // Another chat was opened (or "New chat"): show it, and stop anything still streaming.
  if (serverId !== lastServerId) {
    setLastServerId(serverId);
    if (serverId !== conversationId) {
      setConversationId(serverId);
      setTitle(active?.title ?? null);
      setItems(initialItems);
      setError(null);
      setLive(null);
      setShowChats(false);
    }
  }
  useEffect(() => {
    idRef.current = conversationId;
  }, [conversationId]);
  // Leaving the page stops the stream; the server keeps what was said.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Keep the newest message in view while it streams in.
  useLayoutEffect(() => {
    if (items.length === 0 && !live) return;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [items, live]);

  // The composer grows with its text, up to a limit.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft]);

  const reload = useCallback(async () => {
    const id = idRef.current;
    if (id) {
      const res = await fetch(`/api/assistant?conversation=${id}`, { cache: "no-store" }).catch(() => null);
      if (res?.ok) {
        const data = (await res.json()) as { conversation: { title: string }; items: ChatItem[] };
        setItems(data.items);
        setTitle(data.conversation.title);
      }
    }
    router.refresh();
  }, [router]);

  const run = useCallback(
    async (body: Record<string, unknown>, opts: { optimistic?: string; callId?: string } = {}) => {
      setError(null);
      setStreaming(true);
      setLive([]);
      if (opts.callId) setDeciding(opts.callId);
      if (opts.optimistic) setItems((all) => [...all, { kind: "user", id: `local-${Date.now()}`, text: opts.optimistic! }]);
      const controller = new AbortController();
      abortRef.current = controller;
      let stopped = false;
      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
          setError({ message: data.error ?? "Something went wrong. Please try again.", code: data.code });
          if (opts.optimistic) {
            setItems((all) => all.filter((i) => !i.id.startsWith("local-")));
            setDraft((d) => d || opts.optimistic!);
          }
          return;
        }
        await readEvents(res.body, (e: StreamEvent) => {
          if (e.type === "conversation") {
            idRef.current = e.id;
            setConversationId(e.id);
            setTitle(e.title);
            window.history.replaceState(null, "", `/assistant?c=${e.id}`);
          } else if (e.type === "text") {
            setLive((l) => {
              const all = l ?? [];
              const last = all[all.length - 1];
              return last?.kind === "text" ? [...all.slice(0, -1), { kind: "text", text: last.text + e.text }] : [...all, { kind: "text", text: e.text }];
            });
          } else if (e.type === "activity") {
            setLive((l) => [...(l ?? []), { kind: "activity", text: e.label }]);
          } else if (e.type === "error") {
            setError({ message: e.message, code: e.code });
          }
        });
      } catch {
        if (controller.signal.aborted) stopped = true;
        else setError({ message: "Lost the connection. Check your network and try again." });
      } finally {
        abortRef.current = null;
        // After Stop, give the server a moment to save what was said.
        if (stopped) await new Promise((r) => setTimeout(r, 500));
        await reload();
        setLive(null);
        setStreaming(false);
        setDeciding(null);
      }
    },
    [reload],
  );

  const send = (text: string) => {
    const clean = text.trim();
    if (!clean || streaming) return;
    setDraft("");
    void run({ action: "message", conversationId: conversationId ?? undefined, text: clean }, { optimistic: clean });
  };

  const decide = (callId: string, action: "approve" | "decline") => {
    if (streaming) return;
    void run({ action, callId }, { callId });
  };

  const stop = () => abortRef.current?.abort();

  const empty = items.length === 0 && !live;
  const waiting = items.some((i) => i.kind === "approval" && i.status === "pending");

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
      {/* Chats: a column on desktop, a toggle on phones. */}
      <aside className="hidden lg:block">
        <div className="sticky top-12">
          <p className="eyebrow mb-3 px-1">Chats</p>
          <ConversationList conversations={conversations} activeId={conversationId} onNavigate={() => abortRef.current?.abort()} />
        </div>
      </aside>

      <div className="flex min-h-[calc(100dvh-13rem)] min-w-0 flex-col lg:min-h-[calc(100dvh-7rem)]">
        <header className="mb-6 flex items-center justify-between gap-3 border-b border-line pb-3">
          <div className="min-w-0">
            <p className="eyebrow">Assistant</p>
            <h1 className="mt-1 truncate font-serif text-[1.375rem] leading-tight font-medium text-ink" data-testid="chat-title">
              {title ?? "New chat"}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2 lg:hidden">
            <button
              type="button"
              className="btn-ghost btn-sm"
              aria-expanded={showChats}
              aria-controls="phone-chats"
              onClick={() => setShowChats((v) => !v)}
            >
              <ChatIcon size={16} />
              Chats
            </button>
          </div>
        </header>

        {showChats ? (
          <div id="phone-chats" className="mb-6 rounded-lg border border-line bg-paper p-3 lg:hidden">
            <ConversationList conversations={conversations} activeId={conversationId} onNavigate={() => {
                abortRef.current?.abort();
                setShowChats(false);
              }}
            />
          </div>
        ) : null}

        {notFound ? (
          <p role="status" className="mb-6 rounded-md border border-line bg-surface px-4 py-3 text-sm text-ink-2">
            That chat doesn&apos;t exist or isn&apos;t yours. Start a new one below.
          </p>
        ) : null}

        <div className="flex-1" aria-live="polite" aria-busy={streaming}>
          {empty ? (
            <div className="mx-auto max-w-2xl pt-4 pb-10 lg:pt-10" data-testid="assistant-empty">
              <h2 className="font-serif text-[1.75rem] leading-tight font-medium text-ink sm:text-[2.125rem]">What can I help with?</h2>
              <p className="mt-3 max-w-xl text-[0.9375rem] leading-relaxed text-muted">
                I know the brand, your items and shoot plans, the calendar and the live numbers. I can draft things and make changes in
                the hub, and I always ask before changing anything.
              </p>
              <ul className="mt-8 grid gap-2 sm:grid-cols-2" aria-label="Try asking">
                {STARTERS.map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      onClick={() => send(s)}
                      disabled={!aiConfigured || streaming}
                      className="h-full w-full rounded-lg border border-line bg-paper px-4 py-3 text-left text-[0.9375rem] text-ink-2 transition-colors hover:border-line-strong hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="mx-auto flex max-w-3xl flex-col gap-5 pb-6" data-testid="thread">
              {items.map((item) =>
                item.kind === "user" ? (
                  <UserBubble key={item.id} text={item.text} />
                ) : item.kind === "assistant" ? (
                  <AssistantText key={item.id} text={item.text} />
                ) : item.kind === "activity" ? (
                  <ActivityLine key={item.id} label={item.label} failed={item.failed} />
                ) : (
                  <ApprovalCard key={item.id} item={item} busy={deciding === item.id} disabled={streaming} onDecide={decide} />
                ),
              )}
              {live
                ? live.map((part, i) =>
                    part.kind === "activity" ? (
                      <ActivityLine key={`live-${i}`} label={part.text} />
                    ) : part.text.trim() ? (
                      <AssistantText key={`live-${i}`} text={part.text} live />
                    ) : null,
                  )
                : null}
              {live && streaming && !deciding ? <Thinking /> : null}
              {error ? <ErrorNote error={error} /> : null}
            </div>
          )}
          {empty && error ? (
            <div className="mx-auto max-w-2xl">
              <ErrorNote error={error} />
            </div>
          ) : null}
          <div ref={endRef} />
        </div>

        {/* Composer: sticks above the phone tab bar and to the bottom of the window on desktop. */}
        <div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 -mx-4 bg-gradient-to-t from-paper from-75% to-paper/0 px-4 pt-4 pb-3 sm:-mx-6 sm:px-6 lg:bottom-0 lg:mx-0 lg:px-0 lg:pb-6">
          <form
            className="mx-auto max-w-3xl"
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
          >
            {!aiConfigured ? (
              <p className="mb-2 text-[0.8125rem] text-muted">AI isn&apos;t connected yet. Add ANTHROPIC_API_KEY in Vercel and redeploy.</p>
            ) : capReached && !error ? (
              <p className="mb-2 text-[0.8125rem] text-muted">
                This month&apos;s AI spend cap is reached.{" "}
                <Link href="/settings" className="btn-link text-[0.8125rem]">
                  Raise it in Settings
                </Link>
              </p>
            ) : waiting && !streaming ? (
              <p className="mb-2 text-[0.8125rem] text-muted">Approve or decline the change above, or reply to change the plan.</p>
            ) : null}
            <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-paper p-2 shadow-[0_10px_30px_-22px_rgb(0_0_0/0.45)] focus-within:border-ink focus-within:ring-1 focus-within:ring-ink">
              <label htmlFor="assistant-input" className="sr-only">
                Message the assistant
              </label>
              <textarea
                id="assistant-input"
                ref={textareaRef}
                rows={1}
                value={draft}
                maxLength={8000}
                disabled={!aiConfigured}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(draft);
                  }
                }}
                placeholder="Ask anything, or ask for a change"
                className="max-h-[220px] min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-[0.9375rem] leading-relaxed text-ink outline-none placeholder:text-muted/70 focus-visible:outline-none! disabled:cursor-not-allowed"
              />
              {streaming ? (
                <button type="button" onClick={stop} className="btn-dark h-10 w-10 shrink-0 px-0" aria-label="Stop">
                  <StopIcon size={18} />
                </button>
              ) : (
                <button
                  type="submit"
                  className="btn-primary h-10 w-10 shrink-0 px-0 disabled:bg-surface-2 disabled:text-muted disabled:opacity-100"
                  aria-label="Send"
                  disabled={!aiConfigured || !draft.trim()}
                >
                  <SendIcon size={18} />
                </button>
              )}
            </div>
            <p className="mt-1.5 hidden text-[0.75rem] text-muted sm:block">Enter to send, Shift+Enter for a new line. Changes always need your approval.</p>
          </form>
        </div>
      </div>
    </div>
  );
}
