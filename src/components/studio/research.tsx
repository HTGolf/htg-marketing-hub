"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FilmIcon, ExternalIcon, PlusIcon } from "@/components/ui/icons";
import {
  channels,
  benchmarks,
  latest,
  tactics,
  gaps,
  metrics,
  examples,
  compare,
  engagement,
  observation,
  type Entry,
  type Observation,
} from "@/lib/studio/research";
import { PRODUCT_LINES } from "@/lib/constants";
import type { Video } from "@/lib/studio/youtube";
import { lookup, makeItem, writeObservation } from "@/app/(app)/studio/competitors/actions";

const rate = (n: number | null) => (n === null ? "—" : n.toFixed(2) + "%");
const num = (v: string | number | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("en-US"));

function Source({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-sm font-medium text-fg-2 hover:text-fg"
    >
      {children}
      <ExternalIcon size={14} />
    </a>
  );
}

function Discover({ connected }: { connected: boolean }) {
  const [query, setQuery] = useState("Cleveland Golf");
  const [videos, setVideos] = useState<Video[]>([]);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const q = encodeURIComponent(query.trim());
  return (
    <section className="card space-y-4 p-5">
      <h2 className="font-semibold">Find public examples</h2>
      <div className="flex flex-wrap items-center gap-4">
        <input
          className="field sm:max-w-60"
          aria-label="Competitor or topic"
          placeholder="Brand or topic"
          maxLength={100}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {q && (
          <>
            <Source url={"https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&q=" + q}>
              Meta Ad Library
            </Source>
            <Source url={"https://www.google.com/search?q=site%3Ainstagram.com%2FReel%2F+" + q}>
              Instagram via Google
            </Source>
            <Source url={"https://www.tiktok.com/search?q=" + q}>TikTok</Source>
            <Source url={"https://www.youtube.com/results?search_query=" + q}>YouTube</Source>
          </>
        )}
      </div>
      <p className="hint">
        Study recent posts alongside ordinary performers. Look for repeated questions in the comments. An active ad
        alone tells you nothing about its return.
      </p>
      {connected ? (
        <form
          className="border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const handle = String(new FormData(e.currentTarget).get("handle")).trim();
            setError("");
            setVideos([]);
            start(async () => {
              try {
                const result = await lookup(handle);
                if (result.videos) setVideos(result.videos);
                else setError(result.error);
              } catch {
                setError("Could not reach YouTube.");
              }
            });
          }}
        >
          <div className="flex flex-wrap gap-2">
            <input
              name="handle"
              required
              className="field sm:max-w-60"
              placeholder="@ChannelHandle"
              aria-label="YouTube handle"
            />
            <button className="btn-secondary" disabled={busy}>
              {busy ? "Checking…" : "Check YouTube uploads"}
            </button>
          </div>
          {error && (
            <p role="alert" className="hint">
              {error}
            </p>
          )}
          {videos.length > 0 && (
            <div className="mt-3 max-h-80 overflow-auto">
              <p className="eyebrow">YouTube · {videos[0].snippet.channelTitle}</p>
              {videos.map((v) => (
                <div key={v.id} className="flex flex-wrap justify-between gap-2 border-b border-line py-3">
                  <Source url={"https://www.youtube.com/watch?v=" + encodeURIComponent(v.id)}>{v.snippet.title}</Source>
                  <p className="text-xs text-muted">
                    {v.snippet.publishedAt.slice(0, 10)} · {num(v.statistics.viewCount)} views ·{" "}
                    {num(v.statistics.likeCount)} likes · {num(v.statistics.commentCount)} comments
                  </p>
                </div>
              ))}
            </div>
          )}
        </form>
      ) : (
        <p className="hint">For in-app channel lookups, connect a YouTube Data API key with YOUTUBE_API_KEY.</p>
      )}
    </section>
  );
}

function Summary({
  rows,
  channel,
  entries,
  brand,
}: {
  rows: Entry[];
  channel: string;
  entries: Entry[];
  brand: string;
}) {
  const posts = latest(rows);
  const { gaps: missing } = compare(posts);
  const matches = benchmarks(entries, brand, channel);
  const lead = matches.find((m) => m.ready && m.delta !== null && m.delta > 0);
  return (
    <section className="card grid gap-6 p-5 sm:grid-cols-2">
      <div>
        <h2 className="font-semibold">Gaps across {posts.length} sources</h2>
        {missing.map((g) => (
          <div key={g.label} className="mt-3 flex items-center gap-2 text-sm">
            <span className="w-24 text-fg-2">{g.label}</span>
            <span className="h-1.5 flex-1 rounded bg-panel-hi">
              <span style={{ width: (g.n / posts.length) * 100 + "%" }} className="block h-full rounded bg-brand-hi" />
            </span>
            {g.n}
          </div>
        ))}
        <p className="hint">{gaps[missing[0].label as keyof typeof gaps]}</p>
      </div>
      <div>
        <h2 className="font-semibold">Engagement by approach</h2>
        {channel ? (
          <div className="mt-3 text-sm">
            <div className="grid grid-cols-[1fr_5rem_5rem] text-xs text-muted">
              <span>Product · approach</span>
              <span>Rivals</span>
              <span>HTG</span>
            </div>
            {matches.map(({ label, them, us }) => (
              <div className="grid grid-cols-[1fr_5rem_5rem] gap-y-1 border-b border-line py-2" key={label}>
                <span>{label}</span>
                {[them, us].map((g, i) => (
                  <div key={i}>
                    <b>{rate(g?.median ?? null)}</b>
                    <p className="text-xs text-muted">{g?.measured ?? 0} posts</p>
                  </div>
                ))}
              </div>
            ))}
            {lead && (
              <p className="mt-3 text-sm">
                Test first · {lead.label}. The rival median is {lead.delta!.toFixed(2)} percentage points higher in this
                sample. Try a new opening on the same demonstration.
              </p>
            )}
            {!lead && (
              <p className="hint">Log three measured posts on each side for a test suggestion when HTG trails.</p>
            )}
          </div>
        ) : (
          <p className="hint">Choose one channel to compare similar posts.</p>
        )}
        <p className="hint">
          Median of (likes + comments) ÷ views per post. Only the latest entry per URL counts. Missing counts and zero
          views are excluded. Check age, promotion and sample size before drawing conclusions.
        </p>
      </div>
    </section>
  );
}

function Fields({ initial, today }: { initial?: Observation; today: string }) {
  const [gap, setGap] = useState<Observation["gap"]>(initial?.gap ?? "Proof");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="label">
        Brand
        <input
          required
          className="field mt-1"
          name="brand"
          maxLength={80}
          defaultValue={initial?.brand}
          placeholder="Competitor or HTG"
        />
        <span className="hint">Enter HTG for your own posts.</span>
      </label>
      <label className="label">
        Public source URL
        <input
          required
          type="url"
          className="field mt-1"
          name="url"
          maxLength={800}
          defaultValue={initial?.url}
          placeholder="https://…"
        />
      </label>
      {(
        [
          ["channel", "Channel", channels],
          ["product", "Product", PRODUCT_LINES],
          ["tactic", "Approach", tactics],
        ] as const
      ).map(([name, title, options]) => (
        <label className="label" key={name}>
          {title}
          <select name={name} defaultValue={initial?.[name]} className="field mt-1">
            {options.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      ))}
      <label className="label">
        Observed on
        <input
          required
          type="date"
          className="field mt-1"
          name="observed"
          max={today}
          defaultValue={initial?.observed ?? today}
        />
      </label>
      <div className="sm:col-span-2">
        <div className="grid grid-cols-3 gap-2">
          {(["views", "likes", "comments"] as const).map((k) => (
            <label className="label capitalize" key={k}>
              {k}
              <input
                type="number"
                className="field mt-1"
                min="0"
                step="1"
                name={k}
                placeholder="—"
                defaultValue={initial?.[k] ?? ""}
              />
            </label>
          ))}
        </div>
        <p className="hint">Optional public counts from the same day. Leave unavailable values blank.</p>
      </div>
      <label className="label">
        What works in this example?
        <textarea className="field mt-1" required maxLength={400} name="strength" defaultValue={initial?.strength} />
      </label>
      <label className="label">
        What question could HTG answer?
        <textarea className="field mt-1" required maxLength={400} name="question" defaultValue={initial?.question} />
      </label>
      <label className="label">
        Potential gap
        <select className="field mt-1" name="gap" value={gap} onChange={(e) => setGap(e.target.value as typeof gap)}>
          {Object.keys(gaps).map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <p className="self-center text-sm text-fg-2">{gaps[gap]}</p>
      <label className="label">
        Original HTG opening
        <input className="field mt-1" name="hook" required maxLength={140} defaultValue={initial?.hook} />
      </label>
      <label className="label">
        Measure on HTG
        <select className="field mt-1" name="metric" defaultValue={initial?.metric}>
          {metrics.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label className="label sm:col-span-2">
        How will we demonstrate it?
        <textarea
          className="field mt-1"
          name="action"
          required
          maxLength={400}
          defaultValue={initial?.action}
          placeholder={gaps[gap]}
        />
      </label>
    </div>
  );
}

export function Research({
  entries,
  today,
  connected,
  issue,
}: {
  entries: Entry[];
  today: string;
  connected: boolean;
  issue: string | null;
}) {
  const [board, setBoard] = useState(entries.length > 0);
  const [editor, edit] = useState<{ id?: string; data?: Observation } | null>(null);
  const [brand, filter] = useState("");
  const [channel, choose] = useState("");
  const [message, say] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const rows = entries.filter(({ data: o }) => (!channel || o.channel === channel) && (!brand || o.brand === brand));
  const cards: { id?: string; data: Observation }[] = board ? rows : examples.map((data) => ({ data }));
  function run(fn: () => Promise<void>) {
    say("");
    start(async () => {
      try {
        await fn();
      } catch {
        say("Request failed. Check your connection and try again.");
      }
    });
  }
  function save(id: string | null, data: Observation | null) {
    run(async () => {
      const result = await writeObservation(id, data);
      if (result.error) return say(result.error);
      edit(null);
      setBoard(true);
      filter("");
      choose("");
      say(data ? "Saved to team research." : "Observation removed.");
      router.refresh();
    });
  }
  function create(data: Observation) {
    run(async () => {
      const result = await makeItem(data);
      if (result.ok) router.push("/items/" + result.id);
      else say(result.error);
    });
  }
  function open(value: typeof editor) {
    say("");
    edit(value);
    window.scrollTo({ top: 0 });
  }
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">Content studio</p>
          <h1 className="page-title">Competitor research</h1>
        </div>
        <Link href="/studio" className="btn-secondary">
          <FilmIcon />
          Video editor
        </Link>
      </header>
      {issue && <p className="text-sm text-warn">{issue} You can still create shoot ideas.</p>}
      {message && (
        <p role="status" className="text-sm text-fg-2">
          {message}
        </p>
      )}
      {editor ? (
        <form
          className="card space-y-5 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const fields = Object.fromEntries(new FormData(e.currentTarget));
            const count = (k: string) => (fields[k] ? Number(fields[k]) : null);
            const parsed = observation.safeParse({
              ...fields,
              views: count("views"),
              likes: count("likes"),
              comments: count("comments"),
            });
            if (!parsed.success) return say(parsed.error.issues[0].message);
            if ((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "create") create(parsed.data);
            else save(editor.id ?? null, parsed.data);
          }}
        >
          <h2 className="section-title">{editor.id ? "Edit observation" : "New observation"}</h2>
          <Fields initial={editor.data} today={today} />
          <div className="flex flex-wrap gap-2">
            <button disabled={pending || !!issue} className="btn-primary">
              Save observation
            </button>
            <button disabled={pending} className="btn-secondary" value="create">
              Create item without saving changes
            </button>
            <button disabled={pending} className="btn-quiet" type="button" onClick={() => open(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <Discover connected={connected} />
          <div className="flex flex-wrap items-center gap-2">
            <button className={board ? "btn-quiet" : "btn-secondary"} onClick={() => setBoard(false)}>
              Inspiration
            </button>
            <button className={board ? "btn-secondary" : "btn-quiet"} onClick={() => setBoard(true)}>
              Team research · {entries.length}
            </button>
            <button className="btn-primary sm:ml-auto" onClick={() => open({})}>
              <PlusIcon />
              New observation
            </button>
          </div>
          {board ? (
            <>
              <div className="flex flex-wrap gap-3">
                <select
                  className="field sm:max-w-60"
                  aria-label="Filter competitor"
                  value={brand}
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="">All brands</option>
                  {[...new Set(entries.map((e) => e.data.brand))].map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
                <select
                  className="field sm:max-w-52"
                  aria-label="Filter channel"
                  value={channel}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">All channels</option>
                  {channels.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              {entries.length === 500 && <p className="hint">Showing the most recent 500 observations.</p>}
              {rows.length ? (
                <Summary rows={rows} channel={channel} entries={entries} brand={brand} />
              ) : (
                <p className="card p-6 text-sm">
                  No matching observations. Add a public example or adapt an idea from Inspiration.
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-fg-2">
              Four public references. Each question is a hypothesis to test, and the suggested scripts are original HTG
              concepts. Performance is unverified.
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {cards.map(({ id, data: o }) => (
              <article className="card flex min-w-0 flex-col gap-4 p-5 wrap-anywhere" key={id ?? o.url}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Source url={o.url}>
                    {o.brand} · {o.channel}
                  </Source>
                  <span className="pill">{o.tactic}</span>
                </div>
                {board && (
                  <p className="text-xs text-muted">
                    {o.observed} · {num(o.views)} views · {num(o.likes)} likes · {num(o.comments)} comments ·{" "}
                    {rate(engagement(o))} engagement
                  </p>
                )}
                <p className="text-sm leading-relaxed text-fg-2">{o.strength}</p>
                <div className="border-l-2 border-brand-hi pl-4">
                  <p className="eyebrow mb-1">Opportunity · {o.gap}</p>
                  <p>{o.question}</p>
                </div>
                <div className="grow rounded-lg bg-panel p-4">
                  <p className="eyebrow mb-2">HTG · {o.product}</p>
                  <h2 className="text-xl font-semibold tracking-tight">{o.hook}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-fg-2">{o.action}</p>
                  <p className="hint">Measure · {o.metric}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button disabled={pending} className="btn-secondary btn-sm" onClick={() => create(o)}>
                    Create shoot idea
                  </button>
                  <button className="btn-ghost btn-sm" onClick={() => open({ id, data: o })}>
                    {id ? "Edit" : "Adapt"}
                  </button>
                  {id && (
                    <button
                      disabled={pending}
                      className="btn-quiet btn-sm"
                      onClick={() => {
                        if (confirm("Remove this observation from team research?")) save(id, null);
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
