/**
 * Small inline SVG charts for the performance section. No chart library: lines are drawn in a stretched
 * viewBox with non-scaling strokes, and every text label is HTML so it stays crisp at any width.
 * Colours come from the --chart-* tokens.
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

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/**
 * Daily trend for a KPI tile, bleeding to the tile's edges. Labelled for screen readers; hidden when there is
 * under two days. `tone="bad"` only when the tile's change is a problem.
 */
export function Sparkline({ values, label, tone = "neutral" }: { values: Point[]; label: string; tone?: "neutral" | "bad" }) {
  if (values.length < 2 || values.every((v) => v == null)) return null;
  const { max } = extent([values]);
  const d = linePath(values, 100, 40, max, 3);
  const id = `spark-${slug(label)}`;
  const color = tone === "bad" ? "var(--bad)" : "var(--chart-spark)";
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="block h-12 w-full overflow-visible sm:h-14" role="img" aria-label={label}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: color, stopOpacity: 0.22 }} />
          <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      {/* Fill only a continuous line; a gap would close the shape across the missing days. */}
      {values.every((v) => v != null) ? <path d={`${d}L100,40L0,40Z`} fill={`url(#${id})`} /> : null}
      <path
        d={d}
        fill="none"
        style={{ stroke: color }}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
        className="transition-opacity duration-200"
      />
    </svg>
  );
}

/**
 * Semicircle gauge: the measure as a glowing arc from $0, the goal as a bright tick. Reads from the same
 * value, goal and scale as the figures beside it. `tone` is "below" when the value misses the goal on a
 * meaningful base, "met" at or above it.
 */
export function Gauge({
  value,
  target,
  max,
  label,
  tone,
  formatValue,
  formatGap,
}: {
  value: number | null;
  target: number;
  max: number;
  label: string;
  tone: "met" | "below" | "none";
  formatValue: (n: number) => string;
  formatGap: (n: number) => string;
}) {
  const cx = 120;
  const cy = 118;
  const r = 96;
  const clamp = (n: number) => Math.max(0, Math.min(1, n / max));
  const at = (t: number, radius = r) => {
    const a = Math.PI * (1 - t);
    return [cx + radius * Math.cos(a), cy - radius * Math.sin(a)] as const;
  };
  const arc = (t: number) => {
    const [x0, y0] = at(0);
    const [x1, y1] = at(t);
    return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 0 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
  };
  const goalT = clamp(target);
  const [gx0, gy0] = at(goalT, r - 15);
  const [gx1, gy1] = at(goalT, r + 15);
  const [lx, ly] = at(goalT, r + 24);
  const ticks = Array.from({ length: 13 }, (_, i) => i / 12);
  const gap = value == null ? null : value - target;
  const readTone = tone === "below" ? "text-warn" : tone === "met" ? "text-good" : "text-fg";

  return (
    <div className="relative mx-auto w-full max-w-[18.5rem]" data-testid="hero-gauge">
      <svg
        viewBox="0 0 240 150"
        className="block w-full overflow-visible"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value ?? undefined}
        aria-valuetext={value == null ? "No data" : `${formatValue(value)} per $1, goal ${formatValue(target)}`}
      >
        <defs>
          <linearGradient id="gauge-value" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: "var(--brand)" }} />
            <stop offset="1" style={{ stopColor: "var(--brand-hi)" }} />
          </linearGradient>
        </defs>
        {ticks.map((t) => {
          const [x0, y0] = at(t, r + 9);
          const [x1, y1] = at(t, r + 13);
          return <line key={t} x1={x0} y1={y0} x2={x1} y2={y1} className="stroke-faint" strokeWidth={1.2} />;
        })}
        <path d={arc(1)} fill="none" className="stroke-chart-track" strokeWidth={12} strokeLinecap="round" />
        {value != null && value > 0 ? (
          <path
            d={arc(clamp(value))}
            fill="none"
            stroke="url(#gauge-value)"
            strokeWidth={12}
            strokeLinecap="round"
            className="drop-shadow-[0_0_6px_var(--brand-glow)]"
          />
        ) : null}
        <line x1={gx0} y1={gy0} x2={gx1} y2={gy1} className="stroke-fg" strokeWidth={2.4} strokeLinecap="round" />
        <text
          x={lx}
          y={ly}
          textAnchor={goalT > 0.55 ? "start" : goalT < 0.45 ? "end" : "middle"}
          dominantBaseline="middle"
          className="fill-fg text-[11px] font-semibold tabular-nums"
        >
          {formatValue(target).replace(".00", "")} goal
        </text>
        {/* Scale ends only with data, so an empty gauge never reads as "$0". */}
        {value != null ? (
          <>
            <text x={at(0)[0]} y={cy + 22} textAnchor="middle" className="fill-muted text-[10.5px] font-medium tabular-nums">
              $0
            </text>
            <text x={at(1)[0]} y={cy + 22} textAnchor="middle" className="fill-muted text-[10.5px] font-medium tabular-nums">
              ${max}
            </text>
          </>
        ) : null}
      </svg>
      <div className="absolute inset-x-0 bottom-[14%] text-center" aria-hidden>
        <p className={`text-[1.625rem] leading-none font-[650] tracking-[-0.03em] tabular-nums ${gap == null ? "text-muted" : readTone}`}>
          {gap == null ? "—" : formatGap(gap)}
        </p>
        <p className="mt-1.5 text-[0.75rem] text-muted">
          {gap == null ? "no data" : gap < 0 ? "to goal, per $1 spent" : "above goal, per $1"}
        </p>
      </div>
    </div>
  );
}

export interface TrendSeries {
  label: string;
  values: Point[];
  /** "line" is the lead series (glowing, with an area fill), "dashed" a comparison, "bars" a volume. */
  kind: "line" | "dashed" | "bars";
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
 * Daily chart: the lead line glows over a soft area, a dashed prior period behind it, volume as bars. Hover
 * columns carry a native tooltip with that day's values; a visually hidden table gives screen readers the
 * same numbers.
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
  const lead = series.find((s) => s.kind === "line");
  const lastIdx = lead ? lead.values.map((v, i) => (v == null ? -1 : i)).reduce((a, b) => Math.max(a, b), -1) : -1;
  const lastValue = lead && lastIdx >= 0 ? lead.values[lastIdx] : null;
  const step = n > 1 ? W / (n - 1) : W;
  const barW = Math.min(step * 0.5, 28);

  return (
    <figure className="m-0">
      <div className="relative h-56 sm:h-72">
        {/* Grid lines and y labels (right edge, next to the latest values). */}
        {ticks.map((t) => (
          <div
            key={t}
            className={`absolute right-0 left-0 border-t ${t === 0 ? "border-chart-base" : "border-chart-grid"}`}
            style={{ bottom: `${(t / max) * 100}%` }}
            aria-hidden
          >
            <span className="absolute right-0 -translate-y-1/2 pl-2 text-[0.71875rem] leading-none text-muted tabular-nums">
              {formatAxis(t)}
            </span>
          </div>
        ))}
        <div className="absolute inset-y-0 right-12 left-0">
          {lead ? (
            // The glow: the lead line again, wide and blurred, on its own layer (a CSS filter on the <svg>).
            <svg
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full overflow-visible opacity-80 blur-[7px]"
              aria-hidden
            >
              <path
                d={linePath(lead.values, W, H, max)}
                fill="none"
                className="stroke-chart-sales-glow"
                strokeWidth={6}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
          ) : null}
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            <defs>
              <linearGradient id="trend-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: "var(--chart-area)" }} />
                <stop offset="1" style={{ stopColor: "var(--chart-area)", stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            {series
              .filter((s) => s.kind === "bars")
              .map((s) => (
                <g key={s.label} className="fill-chart-spend">
                  {s.values.map((v, i) =>
                    v == null || v <= 0 ? null : (
                      <rect
                        key={i}
                        x={Math.max(0, Math.min(W - barW, (n === 1 ? W / 2 : i * step) - barW / 2))}
                        y={H * (1 - v / max)}
                        width={barW}
                        height={H * (v / max)}
                      />
                    ),
                  )}
                </g>
              ))}
            {series
              .filter((s) => s.kind === "dashed")
              .map((s) => (
                <path
                  key={s.label}
                  d={linePath(s.values, W, H, max)}
                  fill="none"
                  className="stroke-chart-prior"
                  strokeWidth={1.5}
                  strokeDasharray="4 5"
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              ))}
            {lead ? (
              <>
                {lead.values.every((v) => v != null) ? (
                  <path d={`${linePath(lead.values, W, H, max)}L${W},${H}L0,${H}Z`} fill="url(#trend-area)" />
                ) : null}
                <path
                  d={linePath(lead.values, W, H, max)}
                  fill="none"
                  className="stroke-chart-sales"
                  strokeWidth={2.25}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            ) : null}
          </svg>
          {lastValue != null ? (
            <div
              className="pointer-events-none absolute"
              style={{ left: `${n === 1 ? 50 : (lastIdx / (n - 1)) * 100}%`, bottom: `${(lastValue / max) * 100}%` }}
              aria-hidden
            >
              <span className="absolute h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-fg shadow-[0_0_0_4px_var(--brand-line),0_0_18px_var(--brand-glow)]" />
              <span className="absolute right-3 bottom-3 rounded-[7px] border border-line-strong bg-surface-3 px-2 py-0.5 text-[0.75rem] font-semibold whitespace-nowrap text-fg tabular-nums">
                {dateLabels[lastIdx]} · {formatAxis(lastValue)}
              </span>
            </div>
          ) : null}
          {/* Hover columns: one per day. */}
          <div className="absolute inset-0 flex" aria-hidden>
            {dates.map((d, i) => (
              <div
                key={d}
                className="h-full flex-1 rounded-sm transition-colors duration-150 hover:bg-panel-2"
                title={`${dateLabels[i]}\n${series.map((s) => `${s.label}: ${formatValue(s.values[i] ?? null)}`).join("\n")}`}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="relative mt-3 mr-12 h-4 text-[0.71875rem] text-muted tabular-nums" aria-hidden>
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
