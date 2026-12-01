"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RefreshIcon, SparkIcon } from "@/components/ui/icons";
import { timeAgo } from "@/lib/format";

/** "Last refreshed 2 minutes ago" and Refresh, which forgets the server's short cache and reloads the page. */
export function RefreshBar({ fetchedAt, cacheSeconds }: { fetchedAt: string | null; cacheSeconds: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  // A finished refresh brings a new fetchedAt: the button is ready again.
  useEffect(() => {
    const t = setTimeout(() => setBusy(false), 0);
    return () => clearTimeout(t);
  }, [fetchedAt]);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-[0.8125rem] text-muted" data-testid="inbox-fetched" title={`Read from Instagram; pages reuse it for up to ${cacheSeconds} seconds.`}>
        {fetchedAt ? `Last refreshed ${now ? timeAgo(fetchedAt, now) : "just now"}` : "Not loaded"}
      </span>
      <button
        type="button"
        className="btn-ghost btn-sm"
        disabled={busy}
        data-testid="inbox-refresh"
        onClick={async () => {
          setBusy(true);
          await fetch("/api/instagram/inbox/refresh", { method: "POST" }).catch(() => null);
          router.refresh();
          // If nothing new came back (same fetchedAt), don't leave the button stuck.
          setTimeout(() => setBusy(false), 4000);
        }}
      >
        <RefreshIcon size={15} className={busy ? "animate-spin" : undefined} />
        {busy ? "Refreshing…" : "Refresh"}
      </button>
    </div>
  );
}

export type ReplyOutcome = { ok: true } | { ok: false; error: string };

/**
 * A reply box: text, a limit, "Draft a reply" (the AI, on click only, fills the box for editing) and Send (a
 * person's click; disabled while sending). Each send attempt carries its own idempotency key, kept for a retry
 * of the same click and replaced after it finishes.
 */
export function ReplyBox({
  label,
  placeholder,
  sendLabel,
  disabledReason,
  limit,
  draftBody,
  aiReason,
  onSend,
  autoFocus = false,
  testId,
}: {
  label: string;
  placeholder: string;
  sendLabel: string;
  /** When set, the box can't send and says why. */
  disabledReason: string | null;
  limit: { max: number; unit: "bytes" | "characters" };
  /** The draft route's body, or null when drafting isn't possible here. */
  draftBody: Record<string, string> | null;
  /** Why drafting is off (AI not connected), or null. */
  aiReason: string | null;
  onSend: (text: string, key: string) => Promise<ReplyOutcome>;
  autoFocus?: boolean;
  testId: string;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  // Set synchronously, so a second click before the next render is ignored.
  const inFlight = useRef(false);
  const area = useRef<HTMLTextAreaElement>(null);

  const used = limit.unit === "bytes" ? new TextEncoder().encode(text.trim()).length : [...text.trim()].length;
  const over = used > limit.max;
  const off = Boolean(disabledReason);

  async function draft() {
    if (!draftBody) return;
    setDrafting(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/instagram/inbox/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draftBody) });
      const body = (await res.json().catch(() => ({}))) as { draft?: string; error?: string };
      if (!res.ok || !body.draft) {
        setError(body.error ?? "Couldn't draft a reply. Please try again.");
        return;
      }
      setText(body.draft);
      setNote("Drafted with AI. Read it and edit it before you send: nothing is sent until you press Send.");
      setTimeout(() => area.current?.focus(), 0);
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setDrafting(false);
    }
  }

  async function send() {
    if (inFlight.current || off || over || !text.trim()) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    key.current ??= crypto.randomUUID();
    try {
      const result = await onSend(text, key.current);
      if (result.ok) {
        setText("");
        setNote(null);
        key.current = null;
      } else {
        setError(result.error);
        key.current = null;
      }
    } catch {
      // No answer: keep the key, so pressing Send again is the same attempt and can't send twice.
      setError("Network error. Press Send again to retry the same message; it won't be sent twice.");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <div className="space-y-2" data-testid={testId}>
      <label className="label" htmlFor={`${testId}-text`}>
        {label}
      </label>
      <textarea
        id={`${testId}-text`}
        ref={area}
        className="field min-h-24 resize-y"
        rows={3}
        value={text}
        placeholder={off ? "" : placeholder}
        disabled={off || sending}
        autoFocus={autoFocus}
        aria-invalid={over || undefined}
        aria-describedby={`${testId}-limit`}
        data-testid="reply-text"
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          }
        }}
      />
      {disabledReason ? (
        <p className="text-[0.8125rem] text-warn" data-testid="reply-disabled">
          {disabledReason}
        </p>
      ) : null}
      {note ? (
        <p className="text-[0.8125rem] text-fg-2" data-testid="reply-note">
          {note}
        </p>
      ) : null}
      {error ? (
        <p className="field-error" role="alert" data-testid="reply-error">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${testId}-limit`} className={`text-[0.75rem] tabular-nums ${over ? "text-bad" : "text-muted"}`}>
          {used.toLocaleString("en-US")} / {limit.max.toLocaleString("en-US")} {limit.unit}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {draftBody ? (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={off || drafting || sending || Boolean(aiReason)}
              title={aiReason ?? "Uses AI to write a suggested reply in the brand voice. You edit it before sending."}
              data-testid="reply-draft"
              onClick={draft}
            >
              <SparkIcon size={15} />
              {drafting ? "Drafting…" : "Draft a reply"}
            </button>
          ) : null}
          <button type="button" className="btn-primary btn-sm" disabled={off || sending || drafting || over || !text.trim()} data-testid="reply-send" onClick={send}>
            {sending ? "Sending…" : sendLabel}
          </button>
        </div>
      </div>
      {aiReason && draftBody && !off ? <p className="hint">{aiReason}</p> : null}
    </div>
  );
}

/** POST JSON to an inbox route and turn the answer into ok / a plain error. */
export async function postInbox(url: string, body: unknown): Promise<ReplyOutcome> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (res.ok && out.ok) return { ok: true };
  return { ok: false, error: out.error ?? "That didn't go through. Please try again." };
}
