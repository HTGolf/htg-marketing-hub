import Link from "next/link";
import {
  ArrowRightIcon,
  CalendarIcon,
  ChartIcon,
  PinIcon,
  PlusIcon,
} from "@/components/ui/icons";
import { Banner, PageHeader, SectionHeading } from "@/components/ui/page-header";
import { ChannelDot, CHANNEL_STYLE } from "@/components/calendar/channel";
import { StatusDot, StatusPill } from "@/components/ui/status";
import { getSpendStatus } from "@/lib/ai/run";
import { CALENDAR_SETUP_MESSAGE, entryToItem, monthKey, monthOf, shootsToItems, upNext } from "@/lib/calendar";
import { loadEntries } from "@/lib/calendar-data";
import { STATUSES, type Status } from "@/lib/constants";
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

const PERFORMANCE: { label: string; source: string }[] = [
  { label: "Total sales", source: "Shopify" },
  { label: "Visitors", source: "Shopify" },
  { label: "Conversion rate", source: "Shopify" },
  { label: "CPC", source: "Meta Ads" },
  { label: "ROAS", source: "Meta Ads" },
  { label: "Spend to revenue", source: "Shopify + Meta Ads" },
  { label: "Top performing ad", source: "Meta Ads" },
];

export default async function HomePage() {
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

  return (
    <div>
      <PageHeader eyebrow={formatLongDay(today)} title="Home" />

      {error ? (
        <div className="mb-6">
          <Banner tone="error" role="alert">
            Could not load items: {error.message}
          </Banner>
        </div>
      ) : null}

      {/* Hero: next shoot */}
      <section
        aria-labelledby="next-h"
        className="relative overflow-hidden rounded-xl bg-night text-night-fg"
      >
        <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-brand" />
        <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-end lg:p-10">
          <div className="min-w-0">
            <p id="next-h" className="text-[0.6875rem] font-semibold tracking-[0.18em] text-night-muted uppercase">
              Next shoot
            </p>
            {next ? (
              <>
                <h2 className="mt-3 font-serif text-[2rem] leading-[1.08] font-medium tracking-[-0.01em] sm:text-[2.75rem]">
                  <Link href={`/items/${next.id}`} className="rounded-sm hover:underline hover:decoration-1 hover:underline-offset-8">
                    {next.title}
                  </Link>
                </h2>
                <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-night-muted">
                  <div className="flex items-center gap-2">
                    <dt className="sr-only">Shoot date</dt>
                    <CalendarIcon size={16} />
                    <dd>
                      <span className="text-night-fg">{formatDate(next.shoot_date)}</span>
                      {nextDays !== null ? <span>, {relativeDays(nextDays)}</span> : null}
                    </dd>
                  </div>
                  {next.shoot_location ? (
                    <div className="flex items-center gap-2">
                      <dt className="sr-only">Location</dt>
                      <PinIcon size={16} />
                      <dd className="text-night-fg">{next.shoot_location}</dd>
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
                <h2 className="mt-3 font-serif text-[2rem] leading-[1.08] font-medium sm:text-[2.5rem]">
                  Nothing on the calendar
                </h2>
                <p className="mt-3 text-sm text-night-muted">No upcoming shoot dates set.</p>
              </>
            )}
            <div className="mt-7 flex flex-wrap gap-3">
              {next ? (
                <Link href={`/items/${next.id}`} className="btn-primary">
                  Open shoot plan
                  <ArrowRightIcon size={16} />
                </Link>
              ) : null}
              <Link
                href="/items/new"
                className="btn border border-night-line text-night-fg hover:border-night-muted hover:bg-night-2"
              >
                <PlusIcon size={16} />
                New item
              </Link>
            </div>
          </div>
          {next && nextDays !== null && nextDays >= 0 ? (
            <div className="hidden border-l border-night-line pl-10 text-right lg:block" aria-hidden>
              <p className="font-serif text-[5.5rem] leading-none font-medium tabular-nums">{nextDays}</p>
              <p className="mt-2 text-sm text-night-muted">{nextDays === 1 ? "day to go" : "days to go"}</p>
            </div>
          ) : null}
        </div>
      </section>

      {/* Up next: shoots and calendar entries across channels */}
      <section aria-labelledby="soon-h" className="mt-12" data-testid="up-next">
        <SectionHeading
          id="soon-h"
          title="Up next"
          aside={
            <Link href="/calendar" className="btn-link text-[0.8125rem]">
              Open calendar
            </Link>
          }
        />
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
          <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line lg:grid lg:auto-cols-fr lg:grid-flow-col lg:divide-x lg:divide-y-0">
            {soon.map((it) => {
              const when = it.start < today ? today : it.start;
              const days = daysBetween(today, when);
              const link =
                it.kind === "shoot" ? `/items/${it.itemId}` : `/calendar?month=${monthKey(monthOf(when))}`;
              return (
                <li key={it.key} className="min-w-0">
                  <Link
                    href={link}
                    className={`group flex h-full flex-col gap-1 border-l-[3px] bg-paper px-4 py-3.5 hover:bg-surface lg:px-5 lg:py-4 ${CHANNEL_STYLE[it.channel].rule}`}
                  >
                    <span className="text-[0.6875rem] font-semibold tracking-[0.1em] text-muted uppercase">
                      {formatShortDate(when)}
                      {it.end > it.start ? ` to ${formatShortDate(it.end)}` : ""}
                      {days !== null ? <span className="font-medium tracking-normal normal-case"> · {relativeDays(days)}</span> : null}
                    </span>
                    <span className="truncate font-medium text-ink group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">
                      {it.title}
                    </span>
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

      {/* Pipeline */}
      <section aria-labelledby="pipeline-h" className="mt-12">
        <SectionHeading
          id="pipeline-h"
          title="Pipeline"
          aside={
            <Link href="/items" className="btn-link text-[0.8125rem]">
              All items
            </Link>
          }
        />
        <ol className="grid grid-cols-5 overflow-hidden rounded-lg border border-line">
          {STATUSES.map((s, i) => (
            <li key={s} className={i > 0 ? "border-l border-line" : ""}>
              <Link
                href={`/items?status=${encodeURIComponent(s)}`}
                className="group block h-full px-2 py-4 transition-colors hover:bg-surface sm:px-5 sm:py-5"
                aria-label={`${counts.get(s) ?? 0} ${s}`}
              >
                <span className="block font-serif text-[1.75rem] leading-none font-medium tabular-nums sm:text-[2.5rem]">
                  {counts.get(s) ?? 0}
                </span>
                <span className="mt-2 flex items-center gap-1.5 text-[0.6875rem] text-muted sm:text-sm">
                  <span className="hidden sm:inline-flex">
                    <StatusDot status={s} />
                  </span>
                  <span className="group-hover:text-ink">{s}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        {/* Recent items */}
        <section aria-labelledby="recent-h" className="min-w-0">
          <SectionHeading id="recent-h" title="Recent items" />
          {recent.length > 0 ? (
            <ul className="divide-y divide-line">
              {recent.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/items/${r.id}`}
                    className="group -mx-3 flex items-center justify-between gap-4 rounded-md px-3 py-3.5 hover:bg-surface"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">
                        {r.title}
                      </span>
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
            <div className="rounded-lg border border-dashed border-line-strong px-6 py-10 text-center">
              <p className="font-serif text-xl">No items yet</p>
              <p className="mt-1 text-sm text-muted">Capture an idea and the Creative Director will plan it.</p>
              <Link href="/items/new" className="btn-dark mt-5">
                <PlusIcon size={16} />
                Create your first item
              </Link>
            </div>
          )}
        </section>

        <div className="space-y-12">
          {/* AI spend */}
          <section aria-labelledby="spend-h">
            <h2
              id="spend-h"
              className="mb-4 border-b border-line pb-3 text-[0.8125rem] font-semibold tracking-[0.08em] text-ink uppercase"
            >
              AI spend this month
            </h2>
            {spend ? (
              <div>
                <p className="flex items-baseline gap-2">
                  <span className="font-serif text-[2.25rem] leading-none font-medium tabular-nums">
                    {formatUsd(spend.spentUsd)}
                  </span>
                  <span className="text-sm text-muted">of {formatBudget(spend.capUsd)} cap</span>
                </p>
                <div
                  className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-2"
                  role="meter"
                  aria-label="Share of monthly cap used"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(pct)}
                >
                  <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(pct, spend.spentUsd > 0 ? 1.5 : 0)}%` }} />
                </div>
                {!spend.allowed ? (
                  <p className="mt-3 text-sm font-medium text-brand-strong">Cap reached. AI generation is paused.</p>
                ) : (
                  <p className="mt-3 text-[0.8125rem] text-muted">
                    {formatUsd(spend.remainingUsd)} left · resets {formatShortDate(nextMonthStart(today))}
                  </p>
                )}
                <Link href="/settings" className="btn-link mt-3 text-[0.8125rem]">
                  Change cap
                </Link>
              </div>
            ) : (
              <p className="text-sm text-muted">Spend is unavailable right now.</p>
            )}
          </section>

          {/* Upcoming shoots after the next one */}
          <section aria-labelledby="upcoming-h" id="upcoming">
            <SectionHeading id="upcoming-h" title="Later shoots" />
            {later.length > 0 ? (
              <ul className="space-y-4">
                {later.map((u) => (
                  <li key={u.id} className="flex gap-4">
                    <span className="w-12 shrink-0 border-r border-line pr-3 text-right">
                      <span className="block text-[0.6875rem] font-semibold tracking-[0.1em] text-muted uppercase">
                        {formatShortDate(u.shoot_date).split(" ")[0]}
                      </span>
                      <span className="block font-serif text-xl leading-tight tabular-nums">
                        {formatShortDate(u.shoot_date).split(" ")[1]}
                      </span>
                    </span>
                    <span className="min-w-0">
                      <Link href={`/items/${u.id}`} className="block truncate font-medium hover:underline hover:underline-offset-4">
                        {u.title}
                      </Link>
                      <span className="block truncate text-[0.8125rem] text-muted">
                        {formatDate(u.shoot_date)}
                        {u.shoot_location ? ` · ${u.shoot_location}` : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">{next ? "Nothing else scheduled yet." : "No shoots scheduled."}</p>
            )}
          </section>
        </div>
      </div>

      {/* Performance: Phase 2 placeholders, no numbers until real data is connected */}
      <section aria-labelledby="perf-h" className="mt-14">
        <SectionHeading id="perf-h" title="Performance" aside={<span className="pill">Phase 2</span>} />
        <p className="mb-5 max-w-2xl text-sm leading-relaxed text-muted">
          Sales and ad numbers appear here once Shopify and Meta Ads are connected. Nothing on this page is estimated.
        </p>
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-4">
          {PERFORMANCE.map((m, i) => (
            <li
              key={m.label}
              className={`flex min-h-32 flex-col bg-paper p-4 sm:p-5 ${i === PERFORMANCE.length - 1 ? "col-span-2" : ""}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-[0.8125rem] font-medium text-ink">{m.label}</span>
                <ChartIcon size={16} className="text-line-strong" />
              </span>
              <span className="mt-3 font-serif text-[1.75rem] leading-none text-line-strong" aria-label="No data yet">
                —
              </span>
              <span className="mt-auto pt-4 text-[0.75rem] leading-snug text-muted">
                <span className="block">Needs {m.source}</span>
                <span className="block">Phase 2</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
