import Link from "next/link";
import { RANGE_KEYS, RANGE_LABEL } from "@/lib/metrics/range";
import type { RangeKey } from "@/lib/metrics/types";

/** Segmented date range control. Plain links, so the range lives in the URL (?range=30d). */
export function RangeControl({ value }: { value: RangeKey }) {
  return (
    <nav aria-label="Date range" className="seg grid w-full grid-cols-4 sm:inline-flex sm:w-auto" data-testid="range-control">
      {RANGE_KEYS.map((key) => {
        const active = key === value;
        return (
          <Link
            key={key}
            href={key === "30d" ? "/" : `/?range=${key}`}
            scroll={false}
            aria-current={active ? "true" : undefined}
            className="seg-item"
          >
            {RANGE_LABEL[key]}
          </Link>
        );
      })}
    </nav>
  );
}
