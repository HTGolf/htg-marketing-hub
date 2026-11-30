"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, FilmIcon, PlusIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/page-header";
import {
  entryToItem,
  firstOfMonth,
  itemsByDay,
  itemsByStartDay,
  lastOfMonth,
  layoutWeek,
  monthGrid,
  monthKey,
  monthLabel,
  monthOf,
  parseIso,
  shiftMonth,
  shootsToItems,
  spanDays,
  type CalItem,
  type CalendarEntryRow,
  type ShootSource,
  type WeekBar,
  weekdayOf,
} from "@/lib/calendar";
import { CHANNEL_FILTERS, type ChannelFilter as Filter } from "@/lib/constants";
import { formatDate, formatLongDay, formatShortDate } from "@/lib/format";
import { ChannelDot, CHANNEL_STYLE } from "./channel";
import { EntryDialog, type DialogState } from "./entry-dialog";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function href(month: string | null, channel: Filter | null) {
  const q = new URLSearchParams();
  if (month) q.set("month", month);
  if (channel) q.set("channel", channel);
  const s = q.toString();
  return s ? `/calendar?${s}` : "/calendar";
}

function describe(item: CalItem) {
  const when = item.end > item.start ? `${formatDate(item.start)} to ${formatDate(item.end)}` : formatDate(item.start);
  return `${item.title}, ${item.kind === "shoot" ? "Shoot" : item.channel}, ${when}${item.status ? `, ${item.status}` : ""}`;
}

export function CalendarBoard({
  month,
  channel,
  today,
  entries,
  items,
}: {
  month: string;
  channel: Filter | null;
  today: string;
  entries: CalendarEntryRow[];
  items: (ShootSource & { id: string })[];
}) {
  const ym = useMemo(() => monthOf(`${month}-01`), [month]);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const entryById = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  const all = useMemo(() => [...entries.map(entryToItem), ...shootsToItems(items)], [entries, items]);
  const visible = useMemo(() => (channel ? all.filter((i) => i.channel === channel) : all), [all, channel]);

  const weeks = useMemo(() => monthGrid(ym), [ym]);
  const first = firstOfMonth(ym);
  const last = lastOfMonth(ym);
  const inMonth = useMemo(() => itemsByDay(visible, first, last), [visible, first, last]);
  const agenda = useMemo(() => itemsByStartDay(visible, first, last), [visible, first, last]);
  const count = useMemo(() => new Set([...inMonth.values()].flat().map((i) => i.key)).size, [inMonth]);

  const prev = monthKey(shiftMonth(ym, -1));
  const next = monthKey(shiftMonth(ym, 1));
  const isCurrentMonth = monthKey(ym) === today.slice(0, 7);
  const defaultDate = isCurrentMonth ? today : first;
  const openNew = (date: string) => setDialog({ mode: "new", date });
  const openItem = (item: CalItem) => {
    const entry = item.entryId ? entryById.get(item.entryId) : undefined;
    if (entry) setDialog({ mode: "edit", entry });
  };

  return (
    <div>
      <PageHeader
        title="Calendar"
        description="Campaigns, ads and promotions by channel. Shoot dates from your items appear on their own."
        actions={
          <button type="button" className="btn-primary" onClick={() => openNew(defaultDate)}>
            <PlusIcon size={16} />
            New entry
          </button>
        }
      />

      {/* Month controls */}
      <div className="flex items-center justify-between gap-3 border-t border-line py-4">
        <h2
          className="min-w-0 font-serif text-[1.375rem] leading-none font-medium whitespace-nowrap sm:text-[1.75rem]"
          aria-live="polite"
          data-testid="month-title"
        >
          {monthLabel(ym)}
        </h2>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link
            href={href(prev, channel)}
            aria-label="Previous month"
            className="btn-ghost h-10 w-10 !px-0"
          >
            <ChevronLeftIcon size={18} />
          </Link>
          <Link
            href={href(null, channel)}
            aria-current={isCurrentMonth ? "date" : undefined}
            className="btn-ghost px-3 sm:px-4 aria-[current=date]:bg-surface"
          >
            Today
          </Link>
          <Link href={href(next, channel)} aria-label="Next month" className="btn-ghost h-10 w-10 !px-0">
            <ChevronRightIcon size={18} />
          </Link>
        </div>
      </div>

      {/* Channel chips double as the colour legend */}
      <div className="border-y border-line py-4">
        <ul className="chip-rail" aria-label="Filter by channel">
          {[null, ...CHANNEL_FILTERS].map((c) => {
            const active = (c ?? null) === channel;
            return (
              <li key={c ?? "all"}>
                <Link
                  href={href(monthKey(ym) === today.slice(0, 7) ? null : monthKey(ym), active ? null : c)}
                  aria-current={active ? "true" : undefined}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] transition-colors ${
                    active
                      ? "border-ink bg-ink font-medium text-paper"
                      : "border-line-strong bg-paper text-ink-2 hover:border-ink/50"
                  }`}
                >
                  {c ? <ChannelDot channel={c} className={active ? "ring-1 ring-paper" : ""} /> : null}
                  {c === "Shoot" ? "Shoots" : (c ?? "All")}
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-[0.75rem] text-muted">
          Colour shows the channel. Pick one to see only that channel.
        </p>
      </div>

      <p className="mt-4 mb-3 text-[0.8125rem] text-muted" data-testid="month-count">
        {count === 0 ? "Nothing scheduled" : `${count} ${count === 1 ? "thing" : "things"} scheduled`} in {monthLabel(ym)}
        {channel ? ` · ${channel === "Shoot" ? "Shoots" : channel}` : ""}
        <span className="hidden lg:inline"> · Click a day to add an entry.</span>
      </p>

      {/* Desktop: month grid */}
      <section aria-label={`${monthLabel(ym)} month grid`} className="hidden lg:block" data-testid="month-grid">
        <div className="overflow-hidden rounded-lg border border-line">
          <div className="grid grid-cols-7 border-b border-line bg-surface">
            {WEEKDAYS.map((d, i) => (
              <p
                key={d}
                className={`px-3 py-2 text-[0.6875rem] font-semibold tracking-[0.12em] text-muted uppercase ${i > 0 ? "border-l border-line" : ""}`}
              >
                {d}
              </p>
            ))}
          </div>
          {weeks.map((week, wi) => (
            <WeekRow
              key={week[0]}
              week={week}
              first={wi === 0}
              ym={ym}
              today={today}
              bars={layoutWeek(week, visible)}
              onAdd={openNew}
              onOpen={openItem}
            />
          ))}
        </div>
      </section>

      {/* Phones and tablets: agenda grouped by day */}
      <section aria-label={`${monthLabel(ym)} agenda`} className="lg:hidden" data-testid="agenda">
        {agenda.size === 0 ? (
          <div className="rounded-lg border border-dashed border-line-strong px-6 py-12 text-center">
            <p className="font-serif text-xl">Nothing in {monthLabel(ym)}</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-muted">
              {channel ? "Nothing on this channel this month." : "Add a campaign, send or promotion to plan the month."}
            </p>
            <button type="button" className="btn-dark mt-5" onClick={() => openNew(defaultDate)}>
              <PlusIcon size={16} />
              New entry
            </button>
          </div>
        ) : (
          <ol className="divide-y divide-line border-y border-line">
            {[...agenda.entries()].map(([day, list]) => (
              <li key={day} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3 py-4" data-agenda-day={day}>
                <div className="text-center">
                  <p className="text-[0.6875rem] font-semibold tracking-[0.1em] text-muted uppercase">
                    {WEEKDAYS[weekdayOf(day)]}
                  </p>
                  <p
                    className={`mx-auto mt-0.5 flex h-8 w-8 items-center justify-center rounded-full font-serif text-xl tabular-nums ${
                      day === today ? "bg-brand text-paper" : ""
                    }`}
                  >
                    {parseIso(day)?.day}
                  </p>
                </div>
                <ul className="min-w-0 space-y-2">
                  {list.map((item) => (
                    <li key={`${day}-${item.key}`}>
                      <AgendaRow item={item} onOpen={openItem} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>

      <EntryDialog
        state={dialog}
        items={items.map((i) => ({ id: i.id, title: i.title }))}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}

function WeekRow({
  week,
  first,
  ym,
  today,
  bars,
  onAdd,
  onOpen,
}: {
  week: string[];
  first: boolean;
  ym: { year: number; month: number };
  today: string;
  bars: WeekBar[];
  onAdd: (date: string) => void;
  onOpen: (item: CalItem) => void;
}) {
  const lanes = bars.reduce((n, b) => Math.max(n, b.lane + 1), 0);
  return (
    <div
      className={`grid min-h-[7rem] grid-cols-7 gap-y-0.5 pb-2 ${first ? "" : "border-t border-line"}`}
      style={{ gridTemplateRows: `2.25rem repeat(${Math.max(lanes, 1)}, 1.625rem) minmax(0, 1fr)` }}
      data-week={week[0]}
    >
      {week.map((day, i) => {
        const p = parseIso(day);
        const outside = p?.month !== ym.month;
        return (
          <button
            key={day}
            type="button"
            tabIndex={-1}
            aria-label={`Add entry on ${formatLongDay(day)}`}
            onClick={() => onAdd(day)}
            data-day={day}
            className={`group relative -mb-2 flex items-start justify-start px-3 pt-2 text-left transition-colors hover:bg-surface ${
              i > 0 ? "border-l border-line" : ""
            } ${outside ? "bg-surface/60" : ""}`}
            style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
          >
            <span
              className={`flex h-6 min-w-6 items-center justify-center rounded-full text-[0.8125rem] tabular-nums ${
                day === today ? "bg-brand font-semibold text-paper" : outside ? "text-muted" : "font-medium text-ink"
              }`}
            >
              {p?.day === 1 ? `${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][(p?.month ?? 1) - 1]} 1` : p?.day}
            </span>
            <PlusIcon size={14} className="absolute top-2.5 right-2.5 text-muted opacity-0 group-hover:opacity-100" />
          </button>
        );
      })}
      {bars.map((bar) => (
        <Bar key={`${bar.item.key}-${week[0]}`} bar={bar} onOpen={onOpen} />
      ))}
    </div>
  );
}

function Bar({ bar, onOpen }: { bar: WeekBar; onOpen: (item: CalItem) => void }) {
  const { item } = bar;
  const shoot = item.kind === "shoot";
  const done = item.status === "Done";
  const cls = [
    "relative z-10 flex min-w-0 items-center gap-1.5 truncate text-left text-[0.75rem] leading-none font-medium transition-colors",
    bar.continuesBefore ? "ml-0 rounded-l-none pl-2" : "ml-1 rounded-l-[3px] pl-2",
    bar.continuesAfter ? "mr-0 rounded-r-none" : "mr-1 rounded-r-[3px]",
    shoot
      ? `${CHANNEL_STYLE.Shoot.bar} pr-2`
      : `${bar.continuesBefore ? "border-l-2 border-dotted" : "border-l-[3px]"} ${CHANNEL_STYLE[item.channel].rule} ${
          CHANNEL_STYLE[item.channel].bar
        } pl-1.5 pr-2 ${done ? "text-muted" : "text-ink"}`,
  ].join(" ");
  const style = { gridColumn: `${bar.colStart} / ${bar.colEnd + 1}`, gridRow: bar.lane + 2 };
  const label = describe(item);
  const content = (
    <>
      {shoot ? <FilmIcon size={12} className="shrink-0" /> : null}
      <span className={`truncate ${done ? "line-through decoration-muted/60" : ""}`}>{item.title}</span>
      {item.status === "Live" && !bar.continuesBefore ? (
        <span aria-hidden className="ml-auto shrink-0 text-[0.625rem] font-semibold tracking-[0.08em] text-ok uppercase">
          Live
        </span>
      ) : null}
    </>
  );
  return shoot ? (
    <Link href={`/items/${item.itemId}`} className={cls} style={style} aria-label={label} title={label} data-bar={item.key}>
      {content}
    </Link>
  ) : (
    <button type="button" className={cls} style={style} aria-label={label} title={label} data-bar={item.key} onClick={() => onOpen(item)}>
      {content}
    </button>
  );
}

function AgendaRow({ item, onOpen }: { item: CalItem; onOpen: (item: CalItem) => void }) {
  const shoot = item.kind === "shoot";
  const days = spanDays(item);
  const cls = `flex w-full min-w-0 items-start gap-3 rounded-md border border-line border-l-[3px] bg-paper px-3 py-2.5 text-left hover:bg-surface ${CHANNEL_STYLE[item.channel].rule}`;
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className={`block truncate font-medium ${item.status === "Done" ? "text-muted line-through" : "text-ink"}`}>{item.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[0.8125rem] text-muted">
          <ChannelDot channel={item.channel} />
          {shoot ? "Shoot" : item.channel}
          {days > 1 ? (
            <span>
              · {formatShortDate(item.start)} to {formatShortDate(item.end)}
            </span>
          ) : null}
          {item.status ? <span>· {item.status}</span> : null}
        </span>
      </span>
      {shoot ? <FilmIcon size={16} className="mt-0.5 shrink-0 text-ink" /> : null}
    </>
  );
  return shoot ? (
    <Link href={`/items/${item.itemId}`} className={cls} aria-label={describe(item)}>
      {content}
    </Link>
  ) : (
    <button type="button" className={cls} aria-label={describe(item)} onClick={() => onOpen(item)}>
      {content}
    </button>
  );
}
