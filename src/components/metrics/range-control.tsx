"use client";

import Form from "next/form";
import Link from "next/link";
import { useId, useState } from "react";
import { CalendarIcon, ChevronDownIcon } from "@/components/ui/icons";
import { Popover } from "@/components/ui/popover";
import {
  CALENDAR_RANGES,
  COMPARISONS,
  COMPARISON_LABEL,
  DEFAULT_COMPARISON,
  MAX_RANGE_DAYS,
  MIN_RANGE_DATE,
  QUICK_RANGES,
  RANGE_LABEL,
  dayCount,
  hrefFor,
  rangeHref,
} from "@/lib/metrics/range";
import type { DateRange } from "@/lib/metrics/types";

const COMPARE_SHORT = { previous: "Previous period", year: "Last year", none: "No comparison" } as const;

/**
 * Date range controls. Everything lives in the URL (?range=7d, ?from=…&to=…, ?compare=year), so each view is a
 * link and the server validates it again. Quick picks are a segmented control; custom dates and the calendar
 * presets sit in a popover with native date inputs; the comparison is a small menu of links.
 */
export function RangeControl({ range, today }: { range: DateRange; today: string }) {
  const compare = range.compare;
  const quick = range.preset && QUICK_RANGES.includes(range.preset);
  return (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <nav aria-label="Date range" className="seg grid w-full grid-cols-4 sm:inline-flex sm:w-auto" data-testid="range-control">
        {QUICK_RANGES.map((key) => (
          <Link
            key={key}
            href={rangeHref({ preset: key, compare })}
            scroll={false}
            aria-current={range.preset === key ? "true" : undefined}
            className="seg-item"
          >
            {RANGE_LABEL[key]}
          </Link>
        ))}
      </nav>
      <Popover
        label={quick ? "Custom dates" : `Dates: ${range.label}. Change dates`}
        testId="range-dates"
        align="left"
        panelClassName="w-[min(22rem,calc(100vw-2rem))] sm:right-0 sm:left-auto"
        triggerClassName={`btn-ghost btn-sm ${quick ? "" : "border-line-bright bg-panel-hi"}`}
        triggerContent={
          <>
            <CalendarIcon size={15} />
            <span className="max-w-[14rem] truncate">{quick ? "Custom" : range.label}</span>
            <ChevronDownIcon size={14} className="text-muted" />
          </>
        }
      >
        {(close) => <DatesPanel range={range} today={today} close={close} />}
      </Popover>
      <Popover
        label={`Compare with: ${COMPARISON_LABEL[compare]}`}
        testId="compare-control"
        align="left"
        panelClassName="w-[min(17rem,calc(100vw-2rem))] p-2 sm:right-0 sm:left-auto"
        triggerClassName="btn-ghost btn-sm"
        triggerContent={
          <>
            <span className="text-muted">vs</span>
            <span>{COMPARE_SHORT[compare]}</span>
            <ChevronDownIcon size={14} className="text-muted" />
          </>
        }
      >
        {(close) => (
          <ul aria-label="Compare with" className="grid gap-0.5">
            {COMPARISONS.map((c) => (
              <li key={c}>
                <Link
                  href={hrefFor(range, c)}
                  scroll={false}
                  onClick={close}
                  aria-current={c === compare ? "true" : undefined}
                  data-testid={`compare-option-${c}`}
                  className="flex min-h-10 items-center rounded-md px-3 text-sm text-fg-2 transition-colors hover:bg-panel-2 hover:text-fg aria-[current=true]:bg-panel-hi aria-[current=true]:text-fg"
                >
                  {COMPARISON_LABEL[c]}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Popover>
    </div>
  );
}

function DatesPanel({ range, today, close }: { range: DateRange; today: string; close: () => void }) {
  const [from, setFrom] = useState(range.start);
  const [to, setTo] = useState(range.end);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const fromId = useId();
  const toId = useId();

  function check(e: React.FormEvent<HTMLFormElement>) {
    // The server checks again; this only saves a round trip for the obvious mistakes.
    let msg: string | null = null;
    if (!from || !to) msg = "Pick a start and an end date.";
    else if (from > to) msg = "The start date is after the end date.";
    else if (from > today) msg = "The start date is in the future.";
    else if (dayCount(from, to > today ? today : to) > MAX_RANGE_DAYS) msg = `Pick up to ${MAX_RANGE_DAYS} days.`;
    if (msg) {
      e.preventDefault();
      setError(msg);
      return;
    }
    close();
  }

  return (
    <div>
      <p className="eyebrow mb-2">Presets</p>
      <ul className="mb-4 flex flex-wrap gap-1.5">
        {CALENDAR_RANGES.map((key) => (
          <li key={key}>
            <Link
              href={rangeHref({ preset: key, compare: range.compare })}
              scroll={false}
              onClick={close}
              aria-current={range.preset === key ? "true" : undefined}
              className="filter-chip"
              data-testid={`range-preset-${key}`}
            >
              {RANGE_LABEL[key]}
            </Link>
          </li>
        ))}
      </ul>
      <p className="eyebrow mb-2">Custom dates</p>
      <Form action="/" scroll={false} onSubmit={check} noValidate>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="min-w-0">
            <label htmlFor={fromId} className="label">
              From
            </label>
            <input
              id={fromId}
              name="from"
              type="date"
              required
              min={MIN_RANGE_DATE}
              max={today}
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setError(null);
              }}
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              className="field min-h-10 px-2.5 text-sm tabular-nums"
              data-testid="range-from"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor={toId} className="label">
              To
            </label>
            <input
              id={toId}
              name="to"
              type="date"
              required
              min={MIN_RANGE_DATE}
              max={today}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setError(null);
              }}
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              className="field min-h-10 px-2.5 text-sm tabular-nums"
              data-testid="range-to"
            />
          </div>
        </div>
        {range.compare !== DEFAULT_COMPARISON ? <input type="hidden" name="compare" value={range.compare} /> : null}
        {error ? (
          <p id={errorId} role="alert" className="field-error mt-2" data-testid="range-error">
            {error}
          </p>
        ) : (
          <p className="hint">Up to {MAX_RANGE_DAYS} days. Over three months, the chart groups by week.</p>
        )}
        <button type="submit" className="btn-primary btn-sm mt-3 w-full" data-testid="range-apply">
          Show these dates
        </button>
      </Form>
    </div>
  );
}
