"use client";

import Link from "next/link";
import { useState } from "react";
import { addCompetitor, removeCompetitor } from "@/app/(app)/seo/competitors/actions";
import { PlusIcon, RefreshIcon, SparkIcon, TrashIcon } from "@/components/ui/icons";
import { Banner } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { timeAgo } from "@/lib/format";
import type { SavedTakeaways } from "@/lib/seo/competitor-store";
import { AREA_LABELS, type Takeaway } from "@/lib/seo/competitor-takeaways";

/** Adds a site to the list. Nothing is fetched here: grading starts on the competitor's page. */
export function AddCompetitorForm({ disabled }: { disabled?: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(fd: FormData) {
    setPending(true);
    setError(null);
    // addCompetitor redirects on success, so only an error comes back.
    const r = await addCompetitor(fd);
    setPending(false);
    if (r?.error) setError(r.error);
  }
  return (
    <form action={submit} className="card grid gap-4 p-5 sm:p-6" data-testid="add-competitor">
      <div>
        <label htmlFor="competitor-url" className="label">
          Website
        </label>
        <input id="competitor-url" name="site_url" className="field" placeholder="e.g. titleist.com" autoComplete="off" required maxLength={300} disabled={Boolean(disabled)} />
      </div>
      <div>
        <label htmlFor="competitor-name" className="label">
          Name (optional)
        </label>
        <input id="competitor-name" name="name" className="field" placeholder="Taken from the address if left empty" maxLength={80} disabled={Boolean(disabled)} />
      </div>
      {error || disabled ? (
        <p role="alert" className="text-[0.8125rem] text-bad" data-testid="add-competitor-error">
          {error ?? disabled}
        </p>
      ) : null}
      <div>
        <button className="btn-primary" disabled={pending || Boolean(disabled)} data-testid="add-competitor-submit">
          <PlusIcon size={15} />
          {pending ? "Adding…" : "Add and grade"}
        </button>
      </div>
    </form>
  );
}

export function RemoveCompetitorButton({ id, name }: { id: string; name: string }) {
  const toast = useToast();
  async function remove() {
    if (!window.confirm(`Remove ${name} and its grading results?`)) return;
    const r = await removeCompetitor(id);
    if (r?.error) toast.error(r.error);
  }
  return (
    <button type="button" className="btn-quiet btn-sm" onClick={remove} data-testid="remove-competitor">
      <TrashIcon size={15} />
      Remove
    </button>
  );
}

const IMPACT_TONE = { high: "brand", medium: "neutral", low: "neutral" } as const;
const EFFORT_LABEL = { quick: "Quick fix", medium: "A day or so", project: "Project" } as const;

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin text-brand-hi" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function shortPath(url: string) {
  try {
    const u = new URL(url);
    return u.pathname === "/" ? u.host.replace(/^www\./, "") : u.pathname;
  } catch {
    return url;
  }
}

function TakeawayCard({ t }: { t: Takeaway }) {
  return (
    <li className="well flex min-w-0 flex-col gap-2 px-4 py-4" data-testid="takeaway">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="chip" data-tone={IMPACT_TONE[t.impact]}>
          {t.impact === "high" ? "High impact" : t.impact === "medium" ? "Medium impact" : "Low impact"}
        </span>
        <span className="chip" data-tone="neutral">
          {EFFORT_LABEL[t.effort]}
        </span>
        <span className="text-[0.75rem] text-muted">{AREA_LABELS[t.area]}</span>
      </div>
      <h3 className="text-[0.9375rem] leading-snug font-semibold text-fg">{t.title}</h3>
      <p className="text-[0.84375rem] leading-relaxed text-fg-2">
        <span className="font-medium text-fg">What they do: </span>
        {t.whatTheyDo}
      </p>
      <p className="mt-auto border-t border-line pt-2.5 text-[0.84375rem] leading-relaxed text-fg">
        <span className="font-semibold">For HTG: </span>
        {t.howWeUseIt}
      </p>
      {t.examples.length ? (
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-[0.78125rem] text-muted">
          See:
          {t.examples.map((u) => (
            <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="truncate underline underline-offset-2 hover:text-fg">
              {shortPath(u)}
            </a>
          ))}
        </p>
      ) : null}
    </li>
  );
}

/**
 * "What we can learn": saved AI takeaways for one competitor. Loading the page only reads what is saved; the model
 * runs when someone presses the button. A note says when either audit changed since they were written.
 */
export function TakeawaysPanel({
  competitorId,
  name,
  initial,
  stale,
  canCompare,
  aiConfigured,
  aiNotConnectedMessage,
}: {
  competitorId: string;
  name: string;
  initial: SavedTakeaways | null;
  stale: boolean;
  canCompare: boolean;
  aiConfigured: boolean;
  aiNotConnectedMessage: string;
}) {
  const [saved, setSaved] = useState<SavedTakeaways | null>(initial);
  const [isStale, setStale] = useState(stale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  async function generate(fresh: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/seo/competitors/${competitorId}/takeaways`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fresh }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError({ message: typeof body.error === "string" && body.error ? body.error : "Couldn't write the takeaways. Please try again.", code: body.code });
        return;
      }
      setSaved(body.takeaways as SavedTakeaways);
      setStale(false);
    } catch {
      setError({ message: "Network error. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  const data = saved?.data;
  return (
    <section className="card mt-8 p-5 sm:p-6" aria-labelledby="takeaways-title" aria-busy={busy} data-testid="takeaways" data-state={busy ? "busy" : data ? (isStale ? "stale" : "saved") : "empty"}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h2 id="takeaways-title" className="flex items-center gap-2 text-[1.0625rem] font-semibold tracking-[-0.015em] text-fg">
            <SparkIcon size={17} className="text-brand-hi" />
            What we can learn from {name}
          </h2>
          <p className="mt-1 max-w-2xl text-[0.8125rem] text-muted">
            Specific things they do well that HTG could use, written by AI from both audits. Saved for the whole team, and only rewritten when someone asks.
          </p>
        </div>
        {data && aiConfigured ? (
          <button type="button" className="btn-ghost btn-sm" onClick={() => void generate(true)} disabled={busy} data-testid="takeaways-refresh">
            {busy ? <Spinner /> : <RefreshIcon size={15} />}
            {busy ? "Writing…" : "Write again"}
          </button>
        ) : null}
      </div>

      <div className="mt-5">
        {!canCompare ? (
          <p className="text-[0.875rem] text-muted">
            Run the{" "}
            <Link href="/seo" className="font-medium text-fg underline underline-offset-2">
              Site audit
            </Link>{" "}
            on our store first, so there is something to compare with.
          </p>
        ) : busy && !data ? (
          <div role="status" className="well px-4 py-5" data-testid="takeaways-busy">
            <p className="flex items-center gap-3 text-sm font-medium text-fg">
              <Spinner />
              Comparing both audits and writing takeaways…
            </p>
          </div>
        ) : !data ? (
          <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-line-strong px-4 py-5 sm:flex-row sm:items-center sm:justify-between" data-testid="takeaways-empty">
            <p className="text-sm text-fg-2">No takeaways yet. One short AI call reads the comparison above (not their whole site).</p>
            {aiConfigured ? (
              <button type="button" className="btn-primary btn-sm shrink-0" onClick={() => void generate(false)} disabled={busy} data-testid="takeaways-get">
                <SparkIcon size={15} />
                Find what we can learn
              </button>
            ) : (
              <p className="text-[0.8125rem] text-muted">{aiNotConnectedMessage}</p>
            )}
          </div>
        ) : (
          <div className={busy ? "opacity-60 transition-opacity" : "transition-opacity"}>
            {data.summary ? (
              <p className="mb-4 rounded-lg border border-line bg-panel px-4 py-3 text-sm leading-relaxed text-fg-2" data-testid="takeaways-summary">
                {data.summary}
              </p>
            ) : null}
            {data.items.length ? (
              <ol className="grid gap-2.5 lg:grid-cols-2" data-testid="takeaways-list">
                {data.items.map((t, i) => (
                  <TakeawayCard key={`${i}-${t.title}`} t={t} />
                ))}
              </ol>
            ) : null}
            {data.advantages.length ? (
              <div className="mt-4" data-testid="takeaways-advantages">
                <p className="eyebrow mb-1.5">Where HTG is already ahead</p>
                <ul className="list-disc space-y-1 pl-5 text-[0.84375rem] leading-relaxed text-fg-2">
                  {data.advantages.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.78125rem] text-muted">
              <span suppressHydrationWarning>
                Written {timeAgo(saved!.at)}
                {saved!.by ? ` by ${saved!.by}` : ""}
              </span>
              {isStale ? (
                <span className="inline-flex items-center gap-1.5 text-fg-2" data-testid="takeaways-stale">
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-warn" />
                  One of the audits changed since these were written.{aiConfigured ? " Write again to update them." : ""}
                </span>
              ) : null}
            </p>
          </div>
        )}
        {error ? (
          <div className="mt-4" data-testid="takeaways-error">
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
      </div>
    </section>
  );
}
