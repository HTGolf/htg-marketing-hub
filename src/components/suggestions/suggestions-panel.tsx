"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { RefreshIcon, SparkIcon } from "@/components/ui/icons";
import { Banner } from "@/components/ui/page-header";
import { timeAgo } from "@/lib/format";
import { SUGGESTIONS_SETUP_MESSAGE, type ScopeName } from "@/lib/suggestions/names";
import type { Impact, SuggestionState } from "@/lib/suggestions/types";

const IMPACT: Record<Impact, { label: string; tone: string }> = {
  high: { label: "High impact", tone: "brand" },
  medium: { label: "Medium impact", tone: "neutral" },
  low: { label: "Low impact", tone: "neutral" },
};

interface PanelError {
  message: string;
  code?: string;
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin text-brand-hi" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * "How to improve": saved AI suggestions for one scope and key. Loading the page only reads what is saved;
 * the model runs when someone presses Get suggestions or Refresh. When the data has changed since the saved
 * set was written, a quiet note says so and nothing regenerates by itself.
 *
 * `recheck` changes when the page's own data changes (an item edit, for example): the panel then asks the
 * server again whether the saved set is out of date. That check never calls a model.
 */
export function SuggestionsPanel({
  scope,
  scopeKey,
  initial,
  aiConfigured,
  aiNotConnectedMessage,
  intro,
  busyText = "Reading the details and writing suggestions…",
  recheck,
  heading = true,
  className = "",
}: {
  scope: ScopeName;
  scopeKey: string;
  initial: SuggestionState;
  aiConfigured: boolean;
  aiNotConnectedMessage: string;
  intro: string;
  busyText?: string;
  recheck?: string;
  /** False when the page already has a "How to improve" heading right above. */
  heading?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<SuggestionState>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PanelError | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const headingId = useId();
  const firstCheck = useRef(true);

  // Relative times are worked out in the browser (after hydration) and kept fresh once a minute.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (firstCheck.current) {
      firstCheck.current = false;
      return;
    }
    if (recheck === undefined) return;
    let cancelled = false;
    void (async () => {
      const res = await fetch(`/api/suggestions?scope=${scope}&key=${encodeURIComponent(scopeKey)}`, { cache: "no-store" }).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) : null;
      if (!cancelled && body?.state) setState(body.state as SuggestionState);
    })();
    return () => {
      cancelled = true;
    };
  }, [recheck, scope, scopeKey]);

  async function generate() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, key: scopeKey }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (body.code === "setup") setState({ status: "missing" });
        const msg = typeof body.error === "string" && body.error && !/^\s*[[{]/.test(body.error) ? body.error : "Couldn't get suggestions. Please try again.";
        setError({ message: msg, code: body.code });
        return;
      }
      setState(body.state as SuggestionState);
      setNow(Date.now());
      setStatus(body.reused ? "These were written moments ago from the same data, so they were kept." : "Suggestions updated.");
    } catch {
      setError({ message: "Network error. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  const saved = state.status === "ready" ? state.saved : null;
  const stale = state.status === "ready" && state.stale;

  return (
    <section aria-labelledby={heading ? headingId : undefined} aria-label={heading ? undefined : "AI suggestions"} aria-busy={busy} className={`card p-5 sm:p-6 ${className}`} data-testid={`suggestions-${scope}`} data-state={busy ? "busy" : saved ? (stale ? "stale" : "saved") : state.status === "ready" ? "empty" : state.status}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          {heading ? (
            <h2 id={headingId} className="flex items-center gap-2 text-[1.0625rem] font-semibold tracking-[-0.015em] text-fg">
              <SparkIcon size={17} className="text-brand-hi" />
              How to improve
            </h2>
          ) : null}
          <p className={`${heading ? "mt-1" : ""} max-w-2xl text-[0.8125rem] text-muted`}>{intro}</p>
        </div>
        {saved && aiConfigured ? (
          <button type="button" className="btn-ghost btn-sm" onClick={() => void generate()} disabled={busy} data-testid="suggestions-refresh">
            {busy ? <Spinner /> : <RefreshIcon size={15} />}
            {busy ? "Refreshing…" : "Refresh suggestions"}
          </button>
        ) : null}
      </div>

      <div className="mt-5">
        {state.status === "missing" ? (
          <div data-testid="suggestions-missing">
            <Banner tone="info" role="status">
              {SUGGESTIONS_SETUP_MESSAGE}
            </Banner>
          </div>
        ) : state.status === "unavailable" ? (
          <p className="text-sm text-muted">{state.message}</p>
        ) : busy && !saved ? (
          <div role="status" className="well px-4 py-5" data-testid="suggestions-busy">
            <p className="flex items-center gap-3 text-sm font-medium text-fg">
              <Spinner />
              {busyText}
            </p>
            <div className="mt-4 space-y-2.5 pl-7" aria-hidden>
              <div className="h-2.5 w-11/12 animate-pulse rounded-full bg-panel-2" />
              <div className="h-2.5 w-4/5 animate-pulse rounded-full bg-panel-2" />
              <div className="h-2.5 w-3/5 animate-pulse rounded-full bg-panel-2" />
            </div>
          </div>
        ) : !saved ? (
          <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-line-strong px-4 py-5 sm:flex-row sm:items-center sm:justify-between" data-testid="suggestions-empty">
            <p className="text-sm text-fg-2">
              No suggestions yet. They are written once, saved for the whole team, and only rewritten when someone asks.
            </p>
            {aiConfigured ? (
              <button type="button" className="btn-primary btn-sm shrink-0" onClick={() => void generate()} disabled={busy} data-testid="suggestions-get">
                <SparkIcon size={15} />
                Get suggestions
              </button>
            ) : (
              <p className="text-[0.8125rem] text-muted">{aiNotConnectedMessage}</p>
            )}
          </div>
        ) : (
          <div className={busy ? "opacity-60 transition-opacity" : "transition-opacity"}>
            {saved.note ? (
              <p className="mb-4 rounded-lg border border-line bg-panel px-4 py-3 text-sm text-fg-2" data-testid="suggestions-note">
                {saved.note}
              </p>
            ) : null}
            {saved.suggestions.length ? (
              <ol className="grid gap-2.5 lg:grid-cols-2" data-testid="suggestions-list">
                {saved.suggestions.map((s, i) => (
                  <li key={`${i}-${s.title}`} className="well flex min-w-0 flex-col gap-2 px-4 py-4" data-testid="suggestion">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="chip" data-tone={IMPACT[s.impact].tone}>
                        {IMPACT[s.impact].label}
                      </span>
                    </div>
                    <h3 className="text-[0.9375rem] leading-snug font-semibold text-fg">{s.title}</h3>
                    <p className="text-[0.84375rem] leading-relaxed text-fg-2">{s.why}</p>
                    <p className="mt-auto border-t border-line pt-2.5 text-[0.84375rem] leading-relaxed text-fg">
                      <span className="font-semibold">Next step: </span>
                      {s.action}
                    </p>
                  </li>
                ))}
              </ol>
            ) : null}
            <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.78125rem] text-muted" data-testid="suggestions-meta">
              <span>
                Updated{" "}
                <time dateTime={saved.createdAt} title={saved.createdAt} suppressHydrationWarning>
                  {now == null ? "" : timeAgo(saved.createdAt, now)}
                </time>
                {saved.by ? ` by ${saved.by}` : ""}
              </span>
              {stale ? (
                <span className="inline-flex items-center gap-1.5 text-fg-2" data-testid="suggestions-stale">
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-warn" />
                  Data has changed since these were written.
                  {aiConfigured ? " Refresh to update them." : ""}
                </span>
              ) : null}
            </p>
          </div>
        )}
        {error ? (
          <div className="mt-4" data-testid="suggestions-error">
            <Banner tone="error" role="alert">
              {error.message}
              {error.code === "spend_cap" ? (
                <>
                  {" "}
                  <Link href="/settings" className="font-semibold underline underline-offset-2">
                    Open Settings
                  </Link>
                </>
              ) : null}
            </Banner>
          </div>
        ) : null}
        <p className="sr-only" role="status" aria-live="polite">
          {busy ? busyText : (status ?? "")}
        </p>
      </div>
    </section>
  );
}
