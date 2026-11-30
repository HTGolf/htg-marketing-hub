import Link from "next/link";
import { RANGE_KEYS, RANGE_LABEL } from "@/lib/metrics/range";
import type { RangeKey } from "@/lib/metrics/types";

/** Segmented date range control. Plain links, so the range lives in the URL (?range=30d). */
export function RangeControl({ value }: { value: RangeKey }) {
  return (
    <nav aria-label="Date range" className="inline-flex rounded-md border border-line bg-surface p-0.5" data-testid="range-control">
      {RANGE_KEYS.map((key) => {
        const active = key === value;
        return (
          <Link
            key={key}
            href={key === "30d" ? "/" : `/?range=${key}`}
            scroll={false}
            aria-current={active ? "true" : undefined}
            className={`rounded-[5px] px-2.5 py-1 text-[0.8125rem] font-medium whitespace-nowrap transition-colors sm:px-3 ${
              active ? "bg-paper text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1 ring-line" : "text-muted hover:text-ink"
            }`}
          >
            {RANGE_LABEL[key]}
          </Link>
        );
      })}
    </nav>
  );
}
