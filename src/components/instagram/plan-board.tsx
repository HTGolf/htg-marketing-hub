"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { firstOfMonth, lastOfMonth, monthGrid, monthKey, monthLabel, monthOf, parseIso, shiftMonth } from "@/lib/calendar";
import { PLAN_DEFAULT_TIME, emptyWeeks, entriesByDay, planEntry, type PlanEntry, type PlanKind } from "@/lib/instagram/plan";
import { truncateCaption } from "@/lib/instagram/rules";
import { formatTeamDateTime, formatTeamTime } from "@/lib/instagram/time";
import type { PostView } from "@/lib/instagram/types";
import { CroppedImage } from "./ig-preview";

const DRAG_TYPE = "text/x-ig-post";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const KIND_LABEL: Record<PlanKind, string> = {
  planned: "Planned",
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Posted",
  failed: "Failed",
};

/** Colour adds to the word, never replaces it: planned drafts are dashed, scheduled solid red, posted green. */
const KIND_STYLE: Record<PlanKind, string> = {
  planned: "border border-dashed border-line-bright bg-panel text-fg-2",
  scheduled: "border border-brand-line bg-brand-wash text-fg",
  publishing: "border border-warn-line bg-warn-wash text-fg",
  published: "border border-good-line bg-good-wash text-fg",
  failed: "border border-bad-line bg-bad-wash text-fg",
};

const DOT: Record<PlanKind, string> = {
  planned: "border border-dashed border-fg-2",
  scheduled: "bg-brand-hi",
  publishing: "bg-warn",
  published: "bg-good",
  failed: "bg-bad",
};

function shortDay(iso: string): string {
  const p = parseIso(iso);
  return p ? `${MONTHS[p.month - 1]} ${p.day}` : iso;
}

function longDay(iso: string): string {
  const p = parseIso(iso);
  if (!p) return iso;
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(Date.UTC(p.year, p.month - 1, p.day));
}

function snippet(caption: string, chars = 60): string {
  const t = truncateCaption(caption.replace(/\s+/g, " ").trim(), chars, 1);
  return t.text ? `${t.text}${t.truncated ? "…" : ""}` : "No caption yet";
}

function Thumb({ post, className = "h-9 w-9" }: { post: PostView; className?: string }) {
  const first = post.media[0];
  return (
    <span className={`relative shrink-0 overflow-hidden rounded-[5px] bg-panel-hi ${className}`} aria-hidden>
      {first ? <CroppedImage image={{ url: first.url, crop: first.crop }} /> : null}
    </span>
  );
}

interface Props {
  posts: PostView[];
  /** "2026-12" */
  month: string;
  /** Today in Los Angeles. */
  today: string;
  /** Migration 0014 has run, so drafts can be put on days. */
  planning: boolean;
  username: string;
}

/**
 * The Instagram planner. A month of posts on their days (drafts on their planned day, scheduled posts at their time,
 * posted ones on the day they went out); drag a post to another day to move it (a scheduled post keeps its approval
 * and time of day); "+" on a day starts a post planned for it. Drafts with no day wait on the side, and the grid
 * preview shows how the profile will look once the upcoming posts are out.
 */
export function PlanBoard({ posts: initialPosts, month, today, planning, username }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [posts, setPosts] = useState(initialPosts);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const ym = useMemo(() => monthOf(`${month}-01`), [month]);
  const weeks = useMemo(() => monthGrid(ym), [ym]);
  const byId = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);
  const byDay = useMemo(() => entriesByDay(posts), [posts]);
  const unplanned = useMemo(() => posts.filter((p) => (p.status === "draft" || p.status === "failed") && !p.plannedAt), [posts]);
  const gaps = useMemo(() => emptyWeeks(byDay, today, 6), [byDay, today]);
  const first = firstOfMonth(ym);
  const last = lastOfMonth(ym);
  const inMonth = useMemo(() => [...byDay.entries()].filter(([d]) => d >= first && d <= last).flatMap(([, l]) => l), [byDay, first, last]);
  const counts = useMemo(() => {
    const c: Record<PlanKind, number> = { planned: 0, scheduled: 0, publishing: 0, published: 0, failed: 0 };
    for (const e of inMonth) c[e.kind] += 1;
    return c;
  }, [inMonth]);
  const isCurrentMonth = month === today.slice(0, 7);
  const day = selected ?? (isCurrentMonth ? today : first);

  const href = (m: string | null) => (m ? `/instagram/plan?month=${m}` : "/instagram/plan");

  async function newPost(date: string, time = PLAN_DEFAULT_TIME) {
    setBusy(`new:${date}`);
    const res = await fetch("/api/instagram/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(planning ? { plannedFor: { date, time } } : {}),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { id?: string; error?: string } | undefined;
    if (!res?.ok || !body?.id) {
      setBusy(null);
      toast.error(body?.error ?? "Couldn't start a new post.");
      return;
    }
    router.push(`/instagram/${body.id}`);
  }

  async function moveTo(postId: string, date: string) {
    const post = byId.get(postId);
    if (!post) return;
    const entry = planEntry(post);
    if (entry?.date === date) return;
    if (post.status === "published" || post.status === "publishing") {
      toast.error(post.status === "published" ? "This post is already on Instagram." : "This post is being published right now.");
      return;
    }
    if (date < today) {
      toast.error("Choose today or a later day.");
      return;
    }
    if (!planning) {
      toast.error("Planning days needs migration 0014 (instagram planner) in Supabase.");
      return;
    }
    const time = entry?.time ?? PLAN_DEFAULT_TIME;
    setBusy(postId);
    const res = await fetch(`/api/instagram/posts/${postId}/plan`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, time }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { post?: PostView; error?: string } | undefined;
    setBusy(null);
    if (!res?.ok || !body?.post) {
      toast.error(body?.error ?? "Couldn't move the post.");
      return;
    }
    const moved = body.post;
    setPosts((list) => list.map((p) => (p.id === postId ? moved : p)));
    setSelected(date);
    toast.success(
      moved.status === "scheduled" && moved.scheduledAt ? `Moved. It goes out ${formatTeamDateTime(moved.scheduledAt)}.` : `Planned for ${shortDay(date)}.`,
    );
    router.refresh();
  }

  const dropProps = (date: string) => ({
    onDragOver: (e: React.DragEvent) => {
      // Read the drag's own data type, not state: the first dragover can arrive before React re-renders.
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== date) setOver(date);
    },
    onDragLeave: () => setOver((o) => (o === date ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData(DRAG_TYPE);
      setOver(null);
      setDragging(null);
      if (id) void moveTo(id, date);
    },
  });

  const dragProps = (post: PostView) => {
    const movable = post.status !== "published" && post.status !== "publishing" && planning;
    return {
      draggable: movable,
      onDragStart: (e: React.DragEvent) => {
        e.dataTransfer.setData(DRAG_TYPE, post.id);
        e.dataTransfer.effectAllowed = "move";
        setDragging(post.id);
      },
      onDragEnd: () => {
        setDragging(null);
        setOver(null);
      },
    };
  };

  const dayEntries = byDay.get(day) ?? [];

  return (
    <div className="space-y-6">
      {/* Month controls */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0 text-[1.5rem] leading-none font-[650] tracking-[-0.03em] whitespace-nowrap sm:text-[2rem]" aria-live="polite" data-testid="plan-month">
          {monthLabel(ym)}
        </h2>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link href={href(monthKey(shiftMonth(ym, -1)))} aria-label="Previous month" className="btn-ghost btn-icon">
            <ChevronLeftIcon size={18} />
          </Link>
          <Link href={href(null)} aria-current={isCurrentMonth ? "date" : undefined} className="btn-ghost px-3.5 aria-[current=date]:border-line-bright aria-[current=date]:bg-panel-hi sm:px-4">
            Today
          </Link>
          <Link href={href(monthKey(shiftMonth(ym, 1)))} aria-label="Next month" className="btn-ghost btn-icon">
            <ChevronRightIcon size={18} />
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.8125rem] text-fg-2" data-testid="plan-summary">
        {(["scheduled", "planned", "published", "failed"] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-2">
            <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${DOT[k]}`} />
            <span className="tabular-nums">{counts[k] + (k === "scheduled" ? counts.publishing : 0)}</span> {KIND_LABEL[k].toLowerCase()}
          </span>
        ))}
        <span className="text-muted">
          <span className="hidden lg:inline">Drag a post to another day to move it. </span>Times are Los Angeles time.
        </span>
      </div>

      {gaps.length ? (
        <p className="text-[0.8125rem] text-warn" data-testid="plan-gaps">
          Nothing planned for the {gaps.length === 1 ? "week" : "weeks"} of {gaps.map(shortDay).join(", ")}.
        </p>
      ) : null}
      {!planning ? (
        <p className="text-[0.8125rem] text-muted" data-testid="plan-setup">
          Scheduled and posted posts show here now. To put drafts on days and drag posts around, run migration 0014 (instagram planner) in Supabase.
        </p>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-6">
          {/* Month grid: full chips on large screens, dots on phones (tap a day to see it below) */}
          <section aria-label={`${monthLabel(ym)} Instagram plan`} className="card overflow-hidden" data-testid="plan-grid">
            <div className="grid grid-cols-7 border-b border-line-strong bg-panel">
              {WEEKDAYS.map((d, i) => (
                <p key={d} className={`px-1 py-2.5 text-center text-[0.6875rem] font-semibold tracking-[0.14em] text-muted uppercase lg:px-3 lg:text-left ${i > 0 ? "border-l border-line" : ""}`}>
                  {d}
                </p>
              ))}
            </div>
            {weeks.map((week, wi) => (
              <div key={week[0]} className={`grid grid-cols-7 ${wi > 0 ? "border-t border-line" : ""}`}>
                {week.map((date, i) => {
                  const p = parseIso(date);
                  const outside = p?.month !== ym.month;
                  const entries = byDay.get(date) ?? [];
                  const past = date < today;
                  const isSel = date === day;
                  return (
                    <div
                      key={date}
                      data-day={date}
                      {...dropProps(date)}
                      className={`group relative min-h-[4.25rem] min-w-0 px-1 pt-1.5 pb-2 transition-colors lg:min-h-[8.5rem] lg:px-2 ${i > 0 ? "border-l border-line" : ""} ${
                        outside ? "bg-sunken" : ""
                      } ${over === date ? (past ? "bg-bad-wash" : "bg-brand-wash shadow-[inset_0_0_0_2px_var(--brand-line)]") : ""} ${isSel ? "lg:bg-panel" : ""}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => setSelected(date)}
                          aria-label={`Show ${longDay(date)}`}
                          aria-pressed={isSel}
                          className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[0.8125rem] tabular-nums ${
                            date === today
                              ? "bg-brand font-semibold text-on-brand shadow-[0_0_14px_-2px_var(--brand-glow)]"
                              : isSel
                                ? "bg-panel-hi font-semibold text-fg"
                                : outside
                                  ? "text-faint"
                                  : "font-medium text-fg-2"
                          }`}
                        >
                          {p?.day === 1 ? (
                            <>
                              <span className="hidden lg:inline">{MONTHS[(p?.month ?? 1) - 1]}&nbsp;</span>1
                            </>
                          ) : (
                            p?.day
                          )}
                        </button>
                        {!past ? (
                          <button
                            type="button"
                            className="hidden h-6 w-6 items-center justify-center rounded-full text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-panel-hi hover:text-fg focus-visible:opacity-100 lg:flex"
                            aria-label={`New post on ${longDay(date)}`}
                            disabled={busy !== null}
                            onClick={() => newPost(date)}
                            data-testid="plan-add"
                          >
                            <PlusIcon size={14} />
                          </button>
                        ) : null}
                      </div>
                      {/* Phones and tablets: a dot per post */}
                      {entries.length ? (
                        <button type="button" className="mt-1.5 flex flex-wrap gap-1 px-1 lg:hidden" onClick={() => setSelected(date)} aria-label={`${entries.length} posts on ${longDay(date)}`}>
                          {entries.map((e) => (
                            <span key={e.postId} aria-hidden className={`h-2 w-2 rounded-full ${DOT[e.kind]}`} />
                          ))}
                        </button>
                      ) : null}
                      {/* Large screens: a chip per post */}
                      <ul className="mt-1.5 hidden space-y-1 lg:block">
                        {entries.map((e) => {
                          const post = byId.get(e.postId);
                          if (!post) return null;
                          return (
                            <li key={e.postId}>
                              <PostChip post={post} entry={e} dragProps={dragProps(post)} dim={dragging === post.id || busy === post.id} />
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            ))}
          </section>

          {/* The selected day (on phones this is how the plan is read) */}
          <section className="card p-5 sm:p-6" aria-labelledby="plan-day-h" data-testid="plan-day" data-date={day}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 id="plan-day-h" className="panel-title">
                {longDay(day)}
              </h3>
              {day >= today ? (
                <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => newPost(day)} data-testid="plan-day-new">
                  <PlusIcon size={15} />
                  {busy === `new:${day}` ? "Starting…" : "New post on this day"}
                </button>
              ) : null}
            </div>
            {dayEntries.length ? (
              <ul className="mt-4 space-y-2.5">
                {dayEntries.map((e) => {
                  const post = byId.get(e.postId);
                  if (!post) return null;
                  return (
                    <li key={e.postId}>
                      <Link href={`/instagram/${post.id}`} className="flex items-center gap-3 rounded-md p-2 -m-2 transition-colors hover:bg-panel-2" data-testid="plan-day-post">
                        <Thumb post={post} className="h-12 w-12" />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2 text-[0.75rem] text-muted">
                            <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${KIND_STYLE[e.kind]}`}>{KIND_LABEL[e.kind]}</span>
                            {formatTeamTime(e.at)}
                            {post.scheduledByName && e.kind === "scheduled" ? ` · approved by ${post.scheduledByName}` : ""}
                          </span>
                          <span className="mt-1 block truncate text-[0.875rem] text-fg">{snippet(post.caption, 90)}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3 text-[0.875rem] text-muted">{day < today ? "Nothing went out this day." : "Nothing planned yet."}</p>
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-6">
          <section className="card p-5" aria-labelledby="unplanned-h" data-testid="plan-unplanned">
            <h3 id="unplanned-h" className="panel-title">
              Drafts without a day
            </h3>
            <p className="mt-1 text-[0.8125rem] text-muted">
              <span className="hidden lg:inline">Drag one onto a day to plan it.</span>
              <span className="lg:hidden">Open one and use &ldquo;Plan it for a day&rdquo;.</span>
            </p>
            {unplanned.length ? (
              <ul className="mt-3 space-y-2">
                {unplanned.map((post) => (
                  <li key={post.id}>
                    <Link
                      href={`/instagram/${post.id}`}
                      {...dragProps(post)}
                      className={`flex items-center gap-3 rounded-md border border-line bg-panel p-2 transition-colors hover:border-line-bright ${dragging === post.id ? "opacity-40" : ""} ${planning ? "cursor-grab active:cursor-grabbing" : ""}`}
                      data-testid="plan-unplanned-post"
                    >
                      <Thumb post={post} />
                      <span className="min-w-0 flex-1 truncate text-[0.8125rem] text-fg-2">{snippet(post.caption, 50)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[0.8125rem] text-muted">Every draft has a day.</p>
            )}
          </section>

          <UpcomingGrid posts={posts} username={username} today={today} />
        </aside>
      </div>
    </div>
  );
}

function PostChip({ post, entry, dragProps, dim }: { post: PostView; entry: PlanEntry; dragProps: Record<string, unknown>; dim: boolean }) {
  const movable = Boolean(dragProps.draggable);
  return (
    <Link
      href={`/instagram/${post.id}`}
      {...dragProps}
      title={`${KIND_LABEL[entry.kind]} · ${formatTeamDateTime(entry.at)} · ${snippet(post.caption, 120)}`}
      className={`flex items-center gap-1.5 rounded-[6px] p-1 pr-1.5 text-[0.71875rem] leading-tight transition-[opacity,background-color] ${KIND_STYLE[entry.kind]} ${dim ? "opacity-40" : ""} ${
        movable ? "cursor-grab active:cursor-grabbing" : ""
      }`}
      data-testid="plan-chip"
      data-kind={entry.kind}
      data-post={post.id}
    >
      <Thumb post={post} className="h-7 w-7" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold tabular-nums">{formatTeamTime(entry.at).replace(/ [A-Z]{2,4}$/, "")}</span>
        <span className="block truncate opacity-80">{entry.kind === "planned" ? "Planned" : entry.kind === "published" ? "Posted" : snippet(post.caption, 24)}</span>
      </span>
    </Link>
  );
}

/**
 * How the top of the profile grid will look: upcoming posts (planned and scheduled, latest first, as Instagram shows
 * them) above the ones already posted from the hub. Grid tiles are 3:4 and centre-cropped by default.
 */
function UpcomingGrid({ posts, username, today }: { posts: PostView[]; username: string; today: string }) {
  const upcoming = posts
    .map((p) => ({ p, e: planEntry(p) }))
    .filter((x): x is { p: PostView; e: PlanEntry } => Boolean(x.e && x.e.kind !== "published" && x.e.kind !== "failed" && x.e.date >= today))
    .sort((a, b) => b.e.at.localeCompare(a.e.at));
  const posted = posts
    .filter((p) => p.status === "published")
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
    .map((p) => ({ p, e: planEntry(p) }));
  const tiles = [...upcoming, ...posted].slice(0, 12);

  return (
    <section className="card p-5" aria-labelledby="grid-h" data-testid="plan-grid-preview">
      <h3 id="grid-h" className="panel-title">
        Profile grid, once these are out
      </h3>
      <p className="mt-1 text-[0.8125rem] text-muted">@{username}: upcoming posts first, then what&apos;s already posted from the hub.</p>
      {tiles.length ? (
        <ul className="mt-3 grid grid-cols-3 gap-0.5 overflow-hidden rounded-md">
          {tiles.map(({ p, e }) => {
            const first = p.media[0];
            const kind = e?.kind ?? "published";
            return (
              <li key={p.id} className="relative aspect-[3/4] overflow-hidden bg-panel-hi">
                <Link href={`/instagram/${p.id}`} className="absolute inset-0" aria-label={`${KIND_LABEL[kind]}: ${snippet(p.caption, 60)}`}>
                  {first ? (
                    <CenteredTile url={first.url} />
                  ) : (
                    <span className="absolute inset-0 flex items-center justify-center text-[0.6875rem] text-muted">No photo</span>
                  )}
                  {kind !== "published" ? (
                    <span className={`absolute right-1 bottom-1 left-1 truncate rounded-[4px] px-1 py-0.5 text-center text-[0.625rem] font-semibold ${KIND_STYLE[kind]} bg-scrim`}>
                      {e ? shortDay(e.date) : ""}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-[0.8125rem] text-muted">Nothing upcoming yet.</p>
      )}
    </section>
  );
}

/** The grid shows a centre crop of the post's first photo. */
function CenteredTile({ url }: { url: string | null }) {
  if (!url) return <span className="absolute inset-0 bg-panel-hi" aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />;
}
