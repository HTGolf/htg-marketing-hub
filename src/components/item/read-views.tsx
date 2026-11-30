import type { BrandCheck, Concept, Location, Shot } from "@/lib/ai/schemas";
import { formatMinutes } from "@/lib/format";
import { groupShotsByScene, shotTotals } from "@/lib/shots";
import { AlertIcon, ArrowRightIcon, BoxIcon, CheckIcon } from "@/components/ui/icons";

const paragraphs = (text: string) =>
  (text ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

function Prose({ text, className = "prose-body" }: { text: string; className?: string }) {
  const ps = paragraphs(text);
  if (ps.length === 0) return <p className="text-sm text-muted italic">Not written yet.</p>;
  return (
    <div className={`space-y-3 ${className}`}>
      {ps.map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p}
        </p>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Concept
export function ConceptView({ concept }: { concept: Concept }) {
  const rows: { label: string; node: React.ReactNode }[] = [
    { label: "Story", node: <Prose text={concept.story} /> },
    {
      label: "Key message",
      node: <p className="text-[1.25rem] leading-snug font-semibold tracking-[-0.02em] text-fg">{concept.key_message}</p>,
    },
    { label: "Proof", node: <Prose text={concept.proof} /> },
    {
      label: "Call to action",
      node: concept.call_to_action ? (
        <p className="inline-flex items-center gap-2 border-b-2 border-brand-hi pb-0.5 text-[0.9375rem] font-semibold text-fg">
          {concept.call_to_action}
          <ArrowRightIcon size={16} className="text-brand-hi" />
        </p>
      ) : (
        <p className="text-sm text-muted italic">Not written yet.</p>
      ),
    },
    { label: "Tone notes", node: <Prose text={concept.tone_notes} /> },
  ];
  return (
    <div>
      <figure className="card bloom relative overflow-hidden px-6 py-7 sm:px-10 sm:py-10">
        <span aria-hidden className="viewfinder" />
        <figcaption className="eyebrow relative mb-4">The hook</figcaption>
        <blockquote className="relative">
          <p className="max-w-4xl text-[1.625rem] leading-[1.15] font-semibold tracking-[-0.03em] text-balance text-fg sm:text-[2.25rem]">
            &ldquo;{concept.hook}&rdquo;
          </p>
        </blockquote>
      </figure>
      <dl className="card mt-3 divide-y divide-line">
        {rows.map((r) => (
          <div key={r.label} className="grid gap-2 px-5 py-5 sm:px-6 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-8">
            <dt className="eyebrow md:pt-1">{r.label}</dt>
            <dd className="max-w-[68ch]">{r.node}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// ------------------------------------------------------------------ Locations
/** Splits a "check before booking" note into checklist items on line breaks and semicolons. */
export function checklist(text: string): string[] {
  return (text ?? "")
    .split(/\n|;\s*/)
    .map((s) => s.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean);
}

export function LocationsView({ locations, bookedVenue }: { locations: Location[]; bookedVenue?: string | null }) {
  if (locations.length === 0) return <p className="text-sm text-muted">No locations listed.</p>;
  return (
    <ol className="grid gap-3 xl:grid-cols-3">
      {locations.map((loc, i) => (
        <li key={i} className="card flex flex-col p-5 sm:p-6">
          <p className="eyebrow flex items-center gap-2">
            <span>
              <span className="font-mono text-fg-2">{String(i + 1).padStart(2, "0")}</span> · Option {i + 1}
            </span>
            {i === 0 && bookedVenue ? (
              <span className="pill min-h-5 border-good-line bg-good-wash px-2 text-[0.625rem] tracking-[0.08em] text-good">Booked venue</span>
            ) : null}
          </p>
          <h3 className="mt-3 text-[1.25rem] leading-snug font-semibold tracking-[-0.02em] text-fg">{loc.name || "Untitled location"}</h3>
          <dl className="mt-4 space-y-4">
            <div>
              <dt className="text-[0.75rem] font-semibold text-fg">Why it fits</dt>
              <dd className="mt-1 text-[0.875rem] leading-relaxed text-fg-2">{loc.why_it_fits}</dd>
            </div>
            <div>
              <dt className="text-[0.75rem] font-semibold text-fg">What to shoot</dt>
              <dd className="mt-1 text-[0.875rem] leading-relaxed text-fg-2">{loc.what_to_shoot}</dd>
            </div>
          </dl>
          {checklist(loc.check_before_booking).length > 0 ? (
            <div className="mt-auto pt-5">
              <div className="rounded-lg border border-warn-line bg-warn-wash px-4 py-3.5">
                <p className="text-[0.6875rem] font-semibold tracking-[0.12em] text-warn uppercase">Check before booking</p>
                <ul className="mt-2 space-y-1.5">
                  {checklist(loc.check_before_booking).map((c, j) => (
                    <li key={j} className="flex gap-2.5 text-[0.875rem] leading-snug text-fg-2">
                      <BoxIcon size={16} className="mt-0.5 shrink-0 text-warn" />
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

// ------------------------------------------------------------------ Shot list
export function PriorityBadge({ priority }: { priority: Shot["priority"] }) {
  return priority === "must" ? (
    <span className="inline-flex h-6 items-center rounded-full bg-brand/45 px-2.5 text-[0.6875rem] font-[650] tracking-[0.06em] text-on-brand uppercase shadow-[inset_0_0_0_1px_var(--brand-line),0_0_12px_-2px_var(--brand-glow)]">
      Must
    </span>
  ) : (
    <span className="inline-flex h-6 items-center rounded-full px-2.5 text-[0.6875rem] font-semibold tracking-[0.06em] text-fg-2 uppercase shadow-[inset_0_0_0_1px_var(--line-bright)]">
      Nice
    </span>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const dash = (s: string) => (s && s.trim() ? s : "—");
const none = (s: string) => !(s && s.trim());

/** "1 h 15 min" with the units set smaller; the text (and its spaces) stays the same. */
function Duration({ text }: { text: string }) {
  const parts = text.split(" ");
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 ? " " : ""}
          {/^\d+$/.test(p) ? p : <small className="text-[0.5em] font-semibold tracking-normal text-muted">{p}</small>}
        </span>
      ))}
    </>
  );
}

export function ShotTotals({ shots }: { shots: Shot[] }) {
  const t = shotTotals(shots);
  const cells = [
    { label: "Must-have", value: formatMinutes(t.must), sub: `${t.mustCount} ${t.mustCount === 1 ? "shot" : "shots"}`, swatch: "must" },
    {
      label: "Nice-to-have",
      value: formatMinutes(t.nice),
      sub: `${t.count - t.mustCount} ${t.count - t.mustCount === 1 ? "shot" : "shots"}`,
      swatch: "nice",
    },
    { label: "Total", value: formatMinutes(t.total), sub: `${t.count} ${t.count === 1 ? "shot" : "shots"}`, swatch: null },
  ];
  const mustShare = t.total > 0 ? (t.must / t.total) * 100 : 0;
  const hours = Math.floor(t.total / 60);
  const marks = t.total >= 60 && hours <= 10 ? Array.from({ length: hours + 1 }, (_, h) => h).filter((h) => h * 60 < t.total) : [0];
  return (
    <div className="card overflow-hidden">
      <dl className="grid grid-cols-3" data-testid="shot-totals">
        {cells.map((c, i) => (
          <div key={c.label} className={`min-w-0 px-3 py-4 sm:px-6 sm:py-5 ${i > 0 ? "border-l border-line" : ""} ${c.swatch ? "" : "bg-panel"}`}>
            <dt className="flex items-center gap-2 text-[0.625rem] font-semibold tracking-[0.1em] whitespace-nowrap text-muted uppercase sm:text-[0.71875rem]">
              {c.swatch ? (
                <span
                  aria-hidden
                  className={`hidden h-2 w-2 rounded-[2px] sm:inline-block ${
                    c.swatch === "must" ? "bg-brand-hi shadow-[0_0_8px_var(--brand-glow)]" : "bg-faint"
                  }`}
                />
              ) : null}
              {c.label}
            </dt>
            <dd className="num mt-2 text-[1.375rem] leading-none whitespace-nowrap text-fg sm:text-[2.5rem]">
              <Duration text={c.value} />
            </dd>
            <dd className="mt-2 text-[0.75rem] text-muted tabular-nums sm:text-[0.8125rem]">{c.sub}</dd>
          </div>
        ))}
      </dl>
      {/* Share of shoot time that is must-have, on an hour scale. */}
      <div aria-hidden className="px-3 pb-4 sm:px-6 sm:pb-5">
        <div className="flex h-2.5 overflow-hidden rounded-full bg-chart-track">
          <span
            className="rounded-l-full bg-gradient-to-r from-brand to-brand-hi shadow-[0_0_14px_var(--brand-glow)]"
            style={{ width: `${mustShare}%` }}
          />
          <span className="flex-1 bg-[repeating-linear-gradient(135deg,var(--line-bright)_0_4px,var(--line)_4px_8px)]" />
        </div>
        <div className="relative mt-2 h-4 text-[0.6875rem] text-muted tabular-nums">
          {marks.map((h) => (
            <span key={h} className={`absolute whitespace-nowrap ${h === 0 ? "" : "-translate-x-1/2"}`} style={{ left: `${t.total ? ((h * 60) / t.total) * 100 : 0}%` }}>
              {h} h
            </span>
          ))}
          <span className="absolute right-0 whitespace-nowrap text-fg-2">{formatMinutes(t.total)}</span>
        </div>
      </div>
    </div>
  );
}

export function ShotListView({ shots }: { shots: Shot[] }) {
  const groups = groupShotsByScene(shots);
  if (shots.length === 0) return <p className="text-sm text-muted">No shots listed.</p>;
  const t = shotTotals(shots);
  return (
    <div className="space-y-3">
      <ShotTotals shots={shots} />

      {/* Desktop: one table, grouped by scene */}
      <div className="card hidden overflow-hidden lg:block">
        <table className="w-full border-collapse text-left text-[0.875rem]">
          <caption className="sr-only">Shot list grouped by scene</caption>
          <thead>
            <tr className="border-b border-line-strong bg-panel text-[0.6875rem] font-semibold tracking-[0.12em] text-muted uppercase">
              <th scope="col" className="w-14 py-3.5 pr-3 pl-5 font-semibold">#</th>
              <th scope="col" className="py-3.5 pr-4 font-semibold">Shot</th>
              <th scope="col" className="w-[14%] py-3.5 pr-4 font-semibold">Talent</th>
              <th scope="col" className="w-[13%] py-3.5 pr-4 font-semibold">Product</th>
              <th scope="col" className="w-[13%] py-3.5 pr-4 font-semibold">Props</th>
              <th scope="col" className="w-20 py-3.5 pr-4 text-right font-semibold">Time</th>
              <th scope="col" className="w-24 py-3.5 pr-5 text-right font-semibold">Priority</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.scene}>
              <tr className="border-b border-line">
                <th scope="rowgroup" colSpan={7} className="px-5 pt-5 pb-2.5 text-left">
                  <span className="text-[0.9375rem] font-semibold tracking-[-0.01em] text-fg">{g.scene}</span>
                  <span className="ml-2.5 text-[0.78125rem] font-normal text-muted tabular-nums">
                    {g.shots.length} {g.shots.length === 1 ? "shot" : "shots"} · {formatMinutes(g.minutes)}
                  </span>
                </th>
              </tr>
              {g.shots.map(({ shot, detail }) => (
                <tr key={shot.number} data-shot-row className="border-b border-line align-top transition-colors duration-150 hover:bg-panel">
                  <td className={`py-4 pr-3 pl-5 font-mono text-[0.78125rem] tabular-nums ${shot.priority === "must" ? "text-fg-2" : "text-muted"}`}>
                    {pad(shot.number)}
                  </td>
                  <td className="py-4 pr-4">
                    <p className="font-medium text-fg">{dash(shot.action)}</p>
                    <p className="mt-0.5 text-[0.8125rem] text-muted">
                      {[shot.framing, detail].filter(Boolean).join(" · ") || "—"}
                    </p>
                  </td>
                  <td className={`py-4 pr-4 ${none(shot.talent) ? "text-faint" : "text-fg-2"}`}>{dash(shot.talent)}</td>
                  <td className={`py-4 pr-4 ${none(shot.product) ? "text-faint" : "text-fg-2"}`}>{dash(shot.product)}</td>
                  <td className={`py-4 pr-4 ${none(shot.props) ? "text-faint" : "text-fg-2"}`}>{dash(shot.props)}</td>
                  <td className="py-4 pr-4 text-right font-medium whitespace-nowrap text-fg tabular-nums">{shot.est_minutes} min</td>
                  <td className="py-3.5 pr-5 text-right">
                    <PriorityBadge priority={shot.priority} />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        <p className="flex justify-between px-5 py-4 text-[0.8125rem] text-muted tabular-nums">
          <span>
            {t.count} {t.count === 1 ? "shot" : "shots"} across {groups.length} {groups.length === 1 ? "scene" : "scenes"}
          </span>
          <span>
            <span className="font-semibold text-fg">{formatMinutes(t.total)}</span> total
          </span>
        </p>
      </div>

      {/* Phones and tablets: one card per scene, a row per shot */}
      <div className="space-y-3 lg:hidden" data-testid="shot-cards">
        {groups.map((g) => (
          <section key={g.scene} aria-label={g.scene} className="card overflow-hidden">
            <h3 className="flex items-baseline justify-between gap-3 border-b border-line px-4 pt-4 pb-3">
              <span className="text-[0.9375rem] font-semibold tracking-[-0.01em]">{g.scene}</span>
              <span className="text-[0.75rem] whitespace-nowrap text-muted tabular-nums">
                {g.shots.length} {g.shots.length === 1 ? "shot" : "shots"} · {formatMinutes(g.minutes)}
              </span>
            </h3>
            <ul className="divide-y divide-line">
              {g.shots.map(({ shot, detail }) => (
                <li key={shot.number} data-shot-card className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] gap-x-3 px-4 py-4">
                  <span className="pt-0.5 font-mono text-[0.75rem] text-muted tabular-nums">{pad(shot.number)}</span>
                  <div className="min-w-0">
                    <p className="leading-snug font-medium text-fg">{dash(shot.action)}</p>
                    <p className="mt-0.5 text-[0.8125rem] text-muted">{[shot.framing, detail].filter(Boolean).join(" · ") || "—"}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <PriorityBadge priority={shot.priority} />
                    <span className="text-[0.8125rem] font-medium whitespace-nowrap text-fg tabular-nums">{shot.est_minutes} min</span>
                  </div>
                  <dl className="col-span-2 col-start-2 mt-3 grid grid-cols-3 gap-x-3 text-[0.8125rem] leading-snug">
                    {(
                      [
                        ["Talent", shot.talent],
                        ["Product", shot.product],
                        ["Props", shot.props],
                      ] as const
                    ).map(([k, v]) => (
                      <div key={k} className="min-w-0">
                        <dt className="text-[0.625rem] font-semibold tracking-[0.1em] text-muted uppercase">{k}</dt>
                        <dd className={`mt-0.5 break-words ${none(v) ? "text-faint" : "text-fg-2"}`}>{dash(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Brand check
export function BrandCheckView({ check }: { check: BrandCheck }) {
  const pass = check.verdict === "pass";
  const n = check.notes.length;
  return (
    <div className={`card overflow-hidden ${pass ? "border-good-line" : "border-warn-line"}`}>
      <div className={`flex items-start gap-3.5 px-4 py-4 sm:px-6 sm:py-5 ${pass ? "bg-good-wash" : "bg-warn-wash"}`}>
        <span
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
            pass ? "border-good-line text-good" : "border-warn-line text-warn"
          }`}
        >
          {pass ? <CheckIcon size={16} strokeWidth={2.2} /> : <AlertIcon size={16} strokeWidth={2} />}
        </span>
        <div>
          <p className={`font-semibold ${pass ? "text-good" : "text-warn"}`}>
            {pass ? "Passes the brand check" : "Flagged by the Brand Guardian"}
          </p>
          <p className="mt-0.5 text-[0.875rem] text-fg-2">
            {n === 0
              ? "No notes. The plan reads as on-brand."
              : `${n} ${n === 1 ? "note" : "notes"} to ${pass ? "consider" : "resolve before the shoot"}.`}
          </p>
        </div>
      </div>
      {n > 0 ? (
        <ol className="divide-y divide-line">
          {check.notes.map((note, i) => (
            <li key={i} className="grid gap-1.5 px-4 py-4 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-6 sm:px-6">
              <p className="text-[0.75rem] font-semibold tracking-[0.08em] text-fg uppercase sm:pt-0.5">
                <span className="mr-2 font-mono text-muted">{pad(i + 1)}</span>
                {note.rule}
              </p>
              <div className="space-y-1.5 text-[0.875rem] leading-relaxed">
                <p className="text-fg">{note.issue}</p>
                {note.suggestion ? (
                  <p className="flex gap-2 text-fg-2">
                    <ArrowRightIcon size={15} className="mt-[0.2rem] shrink-0 text-brand-hi" />
                    <span>{note.suggestion}</span>
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
