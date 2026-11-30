/**
 * Small inline SVG charts for the performance section. No chart library: lines are drawn in a stretched
 * viewBox with non-scaling strokes, and every text label is HTML so it stays crisp at any width.
 */

type Point = number | null;

function extent(series: Point[][]): { min: number; max: number } {
  const values = series.flat().filter((v): v is number => v != null && Number.isFinite(v));
  if (values.length === 0) return { min: 0, max: 1 };
  const max = Math.max(...values);
  return { min: 0, max: max > 0 ? max : 1 };
}

/** SVG path through the points; gaps (null) break the line. */
function linePath(values: Point[], w: number, h: number, max: number, pad = 0): string {
  const n = values.length;
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) {
      pen = false;
      return;
    }
    const x = n === 1 ? w / 2 : (i / (n - 1)) * w;
    const y = pad + (h - pad * 2) * (1 - v / max);
    d += `${pen ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
    pen = true;
  });
  return d;
}

/** Tiny daily trend for a KPI card. Labelled for screen readers; hidden when there is under two days. */
export function Sparkline({ values, label }: { values: Point[]; label: string }) {
  if (values.length < 2 || values.every((v) => v == null)) return null;
  const { max } = extent([values]);
  const d = linePath(values, 100, 28, max, 2);
  return (
    <svg
      viewBox="0 0 100 28"
      preserveAspectRatio="none"
      className="mt-3 block h-7 w-full overflow-visible text-muted"
      role="img"
      aria-label={label}
    >
      {/* Fill only a continuous line; a gap would close the shape across the missing days. */}
      {values.every((v) => v != null) ? <path d={`${d}L100,28L0,28Z`} fill="currentColor" opacity={0.08} /> : null}
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Bullet graph (Few): grey qualitative bands, the measure as a bar, the goal as a perpendicular tick.
 * `tone` is "below" when the value misses the goal on a meaningful base.
 */
export function BulletBar({
  value,
  target,
  max,
  label,
  tone,
}: {
  value: number | null;
  target: number;
  max: number;
  label: string;
  tone: "met" | "below" | "none";
}) {
  const pct = (n: number) => `${Math.max(0, Math.min(100, (n / max) * 100))}%`;
  return (
    <div
      className="relative h-6 w-full"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value == null ? "No data" : `${value.toFixed(2)} of goal ${target}`}
    >
      {/* Bands: poor (darker) to good (lighter), in one grey. */}
      <div className="absolute inset-0 flex overflow-hidden rounded-[3px]">
        <span className="h-full bg-surface-2" style={{ width: pct(target / 2) }} />
        <span className="h-full bg-surface" style={{ width: `calc(${pct(target)} - ${pct(target / 2)})` }} />
        <span className="h-full flex-1 bg-paper" />
      </div>
      <div className="absolute inset-0 rounded-[3px] ring-1 ring-line ring-inset" />
      {value != null ? (
        <div
          className={`absolute top-1/2 left-0 h-2 -translate-y-1/2 rounded-r-[2px] ${tone === "below" ? "bg-warn" : "bg-ink"}`}
          style={{ width: pct(value) }}
        />
      ) : null}
      <div className="absolute -top-1 -bottom-1 w-[2px] -translate-x-1/2 bg-ink" style={{ left: pct(target) }} aria-hidden />
    </div>
  );
}

export interface TrendSeries {
  label: string;
  values: Point[];
  /** Tailwind text colour class; the line uses currentColor. */
  colorClass: string;
  dashed?: boolean;
}

/** Round axis steps: 0, 250, 500… */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let t = 0; t <= max + step * 0.001; t += step) ticks.push(Math.round(t * 100) / 100);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

/**
 * Daily line chart. Hover columns carry a native tooltip with that day's values; a visually hidden table gives
 * screen readers the same numbers.
 */
export function TrendChart({
  dates,
  dateLabels,
  series,
  formatValue,
  formatAxis,
  label,
}: {
  dates: string[];
  dateLabels: string[];
  series: TrendSeries[];
  formatValue: (n: number | null) => string;
  formatAxis: (n: number) => string;
  label: string;
}) {
  const { max: dataMax } = extent(series.map((s) => s.values));
  const ticks = niceTicks(dataMax);
  const max = ticks[ticks.length - 1];
  const W = 1000;
  const H = 200;
  const n = dates.length;
  const xTicks = Math.min(6, n);
  const xIdx = Array.from({ length: xTicks }, (_, i) => Math.round((i * (n - 1)) / Math.max(1, xTicks - 1)));

  return (
    <figure className="m-0">
      <div className="flex">
        <div className="relative h-52 flex-1">
          {/* Grid lines and y labels (right edge, next to the latest values). */}
          {ticks.map((t) => (
            <div key={t} className="absolute right-0 left-0 border-t border-line" style={{ bottom: `${(t / max) * 100}%` }} aria-hidden>
              <span className="absolute right-0 -translate-y-1/2 bg-paper pl-1.5 text-[0.6875rem] leading-none text-muted tabular-nums">{formatAxis(t)}</span>
            </div>
          ))}
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="absolute inset-y-0 right-12 left-0 h-full w-[calc(100%-3rem)] overflow-visible"
            aria-hidden
          >
            {series.map((s) => (
              <path
                key={s.label}
                d={linePath(s.values, W, H, max)}
                fill="none"
                stroke="currentColor"
                className={s.colorClass}
                strokeWidth={s.dashed ? 1.5 : 2}
                strokeDasharray={s.dashed ? "5 4" : undefined}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
          </svg>
          {/* Hover columns: one per day. */}
          <div className="absolute inset-y-0 right-12 left-0 flex" aria-hidden>
            {dates.map((d, i) => (
              <div
                key={d}
                className="h-full flex-1 hover:bg-ink/[0.04]"
                title={`${dateLabels[i]}\n${series.map((s) => `${s.label}: ${formatValue(s.values[i] ?? null)}`).join("\n")}`}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="relative mt-2 mr-12 h-4 text-[0.6875rem] text-muted tabular-nums" aria-hidden>
        {xIdx.map((i, k) => (
          <span
            key={`${i}-${k}`}
            className={`absolute whitespace-nowrap ${k === 0 ? "" : k === xIdx.length - 1 ? "-translate-x-full" : "-translate-x-1/2"} ${
              // Phones keep the first, middle and last dates only.
              k === 0 || k === xIdx.length - 1 || k === Math.floor((xIdx.length - 1) / 2) ? "" : "hidden sm:block"
            }`}
            style={{ left: `${n === 1 ? 50 : (i / (n - 1)) * 100}%` }}
          >
            {dateLabels[i]}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">{label}</figcaption>
      {/* Tables ignore sr-only's 1px width, so the wrapper clips it. */}
      <div className="sr-only">
      <table>
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            {series.map((s) => (
              <th key={s.label} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dates.map((d, i) => (
            <tr key={d}>
              <th scope="row">{dateLabels[i]}</th>
              {series.map((s) => (
                <td key={s.label}>{formatValue(s.values[i] ?? null)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  );
}
