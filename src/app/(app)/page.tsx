import Link from "next/link";
import { Suspense } from "react";
import { Performance, PerformanceSkeleton, UpdatedPill } from "@/components/metrics/performance";
import { RangeControl } from "@/components/metrics/range-control";
import { HomeSuggestions } from "@/components/suggestions/home-suggestions";
import { ArrowRightIcon, CalendarIcon, ItemsIcon, PinIcon, PlusIcon } from "@/components/ui/icons";
import { Banner, PageHeader, SectionHeading } from "@/components/ui/page-header";
import { ChannelDot, CHANNEL_STYLE } from "@/components/calendar/channel";
import { StatusPill } from "@/components/ui/status";
import { getSpendStatus } from "@/lib/ai/run";
import { CALENDAR_SETUP_MESSAGE, entryToItem, monthKey, monthOf, shootsToItems, upNext } from "@/lib/calendar";
import { loadEntries } from "@/lib/calendar-data";
import { STATUSES, type Status } from "@/lib/constants";
import { metricsToday, parseRangeParams, type RangeParams } from "@/lib/metrics/range";
import {
  daysBetween,
  formatBudget,
  formatDate,
  formatLongDay,
  formatShortDate,
  formatUsd,
  nextMonthStart,
  relativeDays,
  todayIso,
} from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface Row {
  id: string;
  title: string;
  category: string;
  product_line: string;
  status: Status;
  shoot_date: string | null;
  shoot_location: string | null;
  updated_at: string;
}

export default async function HomePage({ searchParams }: { searchParams: Promise<RangeParams> }) {
  const metricsDay = metricsToday();
  const { range, notice } = parseRangeParams(await searchParams, metricsDay);
  const perf = { rangeKey: range.key, compare: range.compare, today: metricsDay };
  const supabase = await createClient();
  const today = todayIso();

  const [{ data: rows, error }, { data: upcoming }, spend, calendar] = await Promise.all([
    supabase
      .from("marketing_items")
      .select("id,title,category,product_line,status,shoot_date,shoot_location,updated_at")
      .order("updated_at", { ascending: false }),
    supabase
      .from("marketing_items")
      .select("id,title,category,product_line,status,shoot_date,shoot_location,updated_at")
      .gte("shoot_date", today)
      .order("shoot_date", { ascending: true })
      .limit(5),
    getSpendStatus(supabase).catch(() => null),
    loadEntries(supabase),
  ]);

  const items = (rows ?? []) as Row[];
  const shoots = (upcoming ?? []) as Row[];
  const counts = new Map<string, number>();
  for (const row of items) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  const next = shoots[0];
  const later = shoots.slice(1);
  const recent = items.slice(0, 5);
  const pct = spend ? Math.min(100, (spend.spentUsd / Math.max(spend.capUsd, 0.01)) * 100) : 0;
  const soon = upNext(
    [...(calendar.ok ? calendar.entries.map(entryToItem) : []), ...shootsToItems(shoots)],
    today,
    5,
  );
  const nextDays = next?.shoot_date ? daysBetween(today, next.shoot_date) : null;

  const statusColor: Record<Status, string> = {
    Idea: "[--c:var(--status-idea)]",
    Planned: "[--c:var(--status-planned)]",
    Shooting: "[--c:var(--status-shooting)]",
    Editing: "[--c:var(--status-editing)]",
    Live: "[--c:var(--status-live)]",
  };

  return (
    <div>
      <PageHeader
        eyebrow={formatLongDay(today)}
        title="Home"
        actions={
          <>
            <RangeControl range={range} today={metricsDay} />
            <Suspense fallback={null}>
              <UpdatedPill {...perf} />
            </Suspense>
          </>
        }
      />

      <nav aria-label="Start work" className="mb-7 flex flex-wrap items-center gap-2">
        <Link className="btn-primary btn-sm" href="/email">Create email</Link>
        <Link className="btn-secondary btn-sm" href="/products">Product ads</Link>
        <Link className="btn-secondary btn-sm" href="/instagram">Instagram</Link>
        <Link className="btn-quiet btn-sm" href="/assistant?q=Review%20our%20last%207%20days%20and%20suggest%20three%20priorities">Plan the week <ArrowRightIcon size={14}/></Link>
      </nav>
      {/* Performance: is our ad money turning into sales, and what is driving it? */}
      <section aria-label="Performance" className="mb-12">
        {notice ? (
          <div className="mb-5" data-testid="range-notice" data-tone={notice.tone}>
            <Banner tone={notice.tone === "error" ? "warn" : "info"} role={notice.tone === "error" ? "alert" : "status"}>
              {notice.text}
            </Banner>
          </div>
        ) : null}
        <Suspense key={`${range.key}|${range.compare}`} fallback={<PerformanceSkeleton />}>
          <Performance {...perf} />
          <HomeSuggestions {...perf} />
        </Suspense>
      </section>

      {error ? (
        <div className="mb-6">
          <Banner tone="error" role="alert">
            Could not load items: {error.message}
          </Banner>
        </div>
      ) : null}

      <SectionHeading
        title="Production"
        aside={
          <Link href="/calendar" className="link-arrow">
            Open calendar
            <ArrowRightIcon size={15} />
          </Link>
        }
      />

      {/* Hero: next shoot */}
      <section aria-labelledby="next-h" className="card bloom relative overflow-hidden">
        <span aria-hidden className="viewfinder" />
        <div className="relative grid gap-8 p-6 sm:p-9 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:px-10">
          <div className="min-w-0">
            <p id="next-h" className="eyebrow flex items-center gap-2">
              <span
                aria-hidden
                className={`h-2 w-2 rounded-full ${next ? "bg-brand-hi shadow-[0_0_10px_var(--brand-glow)]" : "bg-faint"}`}
              />
              Next shoot
              {next ? null : <span className="text-faint">· Standby</span>}
            </p>
            {next ? (
              <>
                <h2 className="mt-3 text-[2rem] leading-[1.04] font-[650] tracking-[-0.04em] text-balance sm:text-[2.75rem]">
                  <Link
                    href={`/items/${next.id}`}
                    className="rounded-sm decoration-brand-hi decoration-2 underline-offset-8 hover:underline"
                  >
                    {next.title}
                  </Link>
                </h2>
                <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-fg-2">
                  <div className="flex items-center gap-2">
                    <dt className="sr-only">Shoot date</dt>
                    <CalendarIcon size={16} className="text-muted" />
                    <dd>
                      <span className="font-medium text-fg">{formatDate(next.shoot_date)}</span>
                      {nextDays !== null ? <span>, {relativeDays(nextDays)}</span> : null}
                    </dd>
                  </div>
                  {next.shoot_location ? (
                    <div className="flex items-center gap-2">
                      <dt className="sr-only">Location</dt>
                      <PinIcon size={16} className="text-muted" />
                      <dd className="text-fg">{next.shoot_location}</dd>
                    </div>
                  ) : null}
                  <div className="flex items-center gap-2">
                    <dt className="sr-only">Category</dt>
                    <dd>
                      {next.category} · {next.product_line}
                    </dd>
                  </div>
                </dl>
              </>
            ) : (
              <>
                <h2 className="mt-3 text-[2rem] leading-[1.04] font-[650] tracking-[-0.04em] sm:text-[2.5rem]">
                  Nothing on the calendar
                </h2>
                <p className="mt-3 max-w-xl text-[0.9375rem] text-fg-2">
                  No upcoming shoot dates set. Add a shoot date to an item to see it here.
                </p>
              </>
            )}
            <div className="mt-7 flex flex-wrap gap-3">
              {next ? (
                <Link href={`/items/${next.id}`} className="btn-primary">
                  Open shoot plan
                  <ArrowRightIcon size={16} />
                </Link>
              ) : null}
              <Link href="/items/new" className={next ? "btn-secondary" : "btn-primary"}>
                <PlusIcon size={16} />
                New item
              </Link>
              <Link href="/studio" className="btn-ghost">Video editor</Link>
              <Link href="/studio/competitors" className="btn-ghost">Competitor research</Link>
            </div>
          </div>
          {next && nextDays !== null && nextDays >= 0 ? (
            <div className="hidden border-l border-line pl-10 text-right lg:block" aria-hidden>
              <p className="num text-[5.5rem] leading-none">{nextDays}</p>
              <p className="mt-2 font-mono text-[0.75rem] tracking-[0.08em] text-muted uppercase">
                {nextDays === 1 ? "day to go" : "days to go"}
              </p>
            </div>
          ) : null}
        </div>
      </section>

      {/* Up next: shoots and calendar entries across channels */}
      <section aria-labelledby="soon-h" className="card mt-4 p-5 sm:p-6" data-testid="up-next">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="soon-h" className="panel-title">
            Up next
          </h2>
          <span className="text-[0.78125rem] text-muted">Shoots and calendar entries</span>
        </div>
        {!calendar.ok && calendar.missing ? (
          <Banner tone="info" role="status">
            {CALENDAR_SETUP_MESSAGE}
          </Banner>
        ) : !calendar.ok ? (
          <p className="text-sm text-muted">The calendar is unavailable right now.</p>
        ) : soon.length === 0 ? (
          <p className="text-sm text-muted">
            Nothing dated coming up. Add a shoot date to an item or{" "}
            <Link href="/calendar" className="btn-link">
              plan something on the calendar
            </Link>
            .
          </p>
        ) : (
          <ol className="grid gap-2 lg:auto-cols-fr lg:grid-flow-col">
            {soon.map((it) => {
              const when = it.start < today ? today : it.start;
              const days = daysBetween(today, when);
              const link =
                it.kind === "shoot" ? `/items/${it.itemId}` : `/calendar?month=${monthKey(monthOf(when))}`;
              return (
                <li key={it.key} className="min-w-0">
                  <Link
                    href={link}
                    className={`group flex h-full flex-col gap-1.5 rounded-lg border border-line border-l-[3px] bg-sunken px-4 py-3.5 transition-colors duration-200 hover:border-line-strong hover:bg-panel-2 ${CHANNEL_STYLE[it.channel].rule}`}
                  >
                    <span className="text-[0.6875rem] font-semibold tracking-[0.1em] text-muted uppercase tabular-nums">
                      {formatShortDate(when)}
                      {it.end > it.start ? ` to ${formatShortDate(it.end)}` : ""}
                      {days !== null ? (
                        <span className="font-medium tracking-normal normal-case"> · {relativeDays(days)}</span>
                      ) : null}
                    </span>
                    <span className="truncate font-medium text-fg">{it.title}</span>
                    <span className="flex items-center gap-1.5 text-[0.8125rem] text-muted">
                      <ChannelDot channel={it.channel} />
                      <span className="truncate">{it.kind === "shoot" ? "Shoot" : it.channel}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* Pipeline */}
        <section aria-labelledby="pipeline-h" className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-4">
            <h2 id="pipeline-h" className="panel-title">
              Pipeline
            </h2>
            <Link href="/items" className="link-arrow">
              All items
              <ArrowRightIcon size={15} />
            </Link>
          </div>
          <ol className="grid gap-0 sm:grid-cols-5 sm:gap-2">
            {STATUSES.map((s) => (
              <li key={s}>
                <Link
                  href={`/items?status=${encodeURIComponent(s)}`}
                  className={`group flex h-full min-h-11 flex-row-reverse items-center justify-between border-b border-line px-0.5 py-2.5 transition-colors duration-200 sm:flex-col sm:items-start sm:justify-start sm:rounded-lg sm:border sm:bg-sunken sm:px-4 sm:pt-4 sm:pb-3.5 sm:hover:border-line-strong sm:hover:bg-panel ${statusColor[s]}`}
                  aria-label={`${counts.get(s) ?? 0} ${s}`}
                >
                  <span className="num text-xl leading-none sm:text-[2.125rem]">{counts.get(s) ?? 0}</span>
                  <span className="flex items-center gap-2 text-sm text-fg-2 group-hover:text-fg sm:mt-2.5 sm:text-[0.8125rem]">
                    <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-(--c) shadow-[0_0_8px_var(--c)]" />
                    {s}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        {/* AI spend */}
        <section aria-labelledby="spend-h" className="card relative p-5 sm:p-6">
          <h2 id="spend-h" className="panel-title mb-4">
            AI spend this month
          </h2>
          {spend ? (
            <div>
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="num text-[2.25rem] leading-none">{formatUsd(spend.spentUsd)}</span>
                <span className="text-sm text-muted">of {formatBudget(spend.capUsd)} cap</span>
              </p>
              <div
                className="mt-5 h-2 overflow-hidden rounded-full bg-chart-track"
                role="meter"
                aria-label="Share of monthly cap used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
              >
                <div
                  className={`h-full rounded-full ${spend.allowed ? "bg-fg" : "bg-bad"}`}
                  style={{ width: `${Math.max(pct, spend.spentUsd > 0 ? 1.5 : 0)}%` }}
                />
              </div>
              {!spend.allowed ? (
                <p className="mt-3 text-sm font-medium text-bad">Cap reached. AI generation is paused.</p>
              ) : (
                <p className="mt-3 flex flex-wrap justify-between gap-x-3 text-[0.8125rem] text-muted tabular-nums">
                  <span>{formatUsd(spend.remainingUsd)} left</span>
                  <span>Resets {formatShortDate(nextMonthStart(today))}</span>
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">Spend is unavailable right now.</p>
          )}
          <Link href="/settings" className="link-arrow absolute top-5 right-5 sm:top-6 sm:right-6">
            Change cap
          </Link>
        </section>

        {/* Recent items */}
        <section aria-labelledby="recent-h" className="card min-w-0 p-5 sm:p-6">
          <div className="mb-2 flex items-center justify-between gap-4">
            <h2 id="recent-h" className="panel-title">
              Recent items
            </h2>
            {recent.length > 0 ? (
              <Link href="/items" className="link-arrow">
                All items
                <ArrowRightIcon size={15} />
              </Link>
            ) : null}
          </div>
          {recent.length > 0 ? (
            <ul className="divide-y divide-line">
              {recent.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/items/${r.id}`}
                    className="group -mx-3 flex items-center justify-between gap-4 rounded-md px-3 py-3.5 transition-colors duration-200 hover:bg-panel-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-fg">{r.title}</span>
                      <span className="mt-0.5 block truncate text-[0.8125rem] text-muted">
                        {r.category} · {r.product_line}
                        {r.shoot_date ? ` · Shoot ${formatShortDate(r.shoot_date)}` : ""}
                      </span>
                    </span>
                    <StatusPill status={r.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center px-4 py-8 text-center">
              <span className="empty-icon" aria-hidden>
                <ItemsIcon size={20} />
              </span>
              <p className="empty-title">No items yet</p>
              <p className="empty-text">Capture an idea and the Creative Director will plan it.</p>
              <Link href="/items/new" className="btn-primary mt-5">
                <PlusIcon size={16} />
                Create your first item
              </Link>
            </div>
          )}
        </section>

        {/* Upcoming shoots after the next one */}
        <section aria-labelledby="upcoming-h" id="upcoming" className="card p-5 sm:p-6">
          <h2 id="upcoming-h" className="panel-title mb-4">
            Later shoots
          </h2>
          {later.length > 0 ? (
            <ul className="space-y-2">
              {later.map((u) => (
                <li key={u.id}>
                  <Link
                    href={`/items/${u.id}`}
                    className="group -mx-2 flex items-center gap-3.5 rounded-md px-2 py-2 transition-colors duration-200 hover:bg-panel-2"
                  >
                    <span className="well flex w-12 shrink-0 flex-col items-center py-1.5">
                      <span className="text-[0.625rem] font-semibold tracking-[0.12em] text-muted uppercase">
                        {formatShortDate(u.shoot_date).split(" ")[0]}
                      </span>
                      <span className="num text-lg leading-tight">{formatShortDate(u.shoot_date).split(" ")[1]}</span>
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-fg">{u.title}</span>
                      <span className="block truncate text-[0.8125rem] text-muted">
                        {formatDate(u.shoot_date)}
                        {u.shoot_location ? ` · ${u.shoot_location}` : ""}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{next ? "Nothing else scheduled yet." : "No shoots scheduled."}</p>
          )}
        </section>
      </div>
    </div>
  );
}
