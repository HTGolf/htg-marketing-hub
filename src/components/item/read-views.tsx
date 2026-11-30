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
      node: <p className="font-serif text-[1.25rem] leading-snug text-ink">{concept.key_message}</p>,
    },
    { label: "Proof", node: <Prose text={concept.proof} /> },
    {
      label: "Call to action",
      node: concept.call_to_action ? (
        <p className="inline-flex items-center gap-2 border-b-2 border-brand pb-0.5 text-[0.9375rem] font-semibold text-ink">
          {concept.call_to_action}
          <ArrowRightIcon size={16} className="text-brand" />
        </p>
      ) : (
        <p className="text-sm text-muted italic">Not written yet.</p>
      ),
    },
    { label: "Tone notes", node: <Prose text={concept.tone_notes} /> },
  ];
  return (
    <div>
      <figure className="relative max-w-4xl border-l-2 border-brand py-1 pl-5 sm:pl-8">
        <figcaption className="eyebrow mb-3">The hook</figcaption>
        <blockquote>
          <p className="font-serif text-[1.625rem] leading-[1.22] font-normal tracking-[-0.01em] text-ink italic sm:text-[2.125rem]">
            &ldquo;{concept.hook}&rdquo;
          </p>
        </blockquote>
      </figure>
      <dl className="mt-10 divide-y divide-line border-y border-line">
        {rows.map((r) => (
          <div key={r.label} className="grid gap-2 py-5 md:grid-cols-[10rem_minmax(0,1fr)] md:gap-8">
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
    <ol className="grid gap-4 xl:grid-cols-3">
      {locations.map((loc, i) => (
        <li key={i} className="card flex flex-col p-5 sm:p-6">
          <p className="eyebrow flex items-center gap-2">
            <span>Option {i + 1}</span>
            {i === 0 && bookedVenue ? <span className="pill py-0 text-[0.625rem] tracking-[0.08em]">Booked venue</span> : null}
          </p>
          <h3 className="mt-2 font-serif text-[1.3125rem] leading-snug font-medium text-ink">{loc.name || "Untitled location"}</h3>
          <dl className="mt-4 space-y-4">
            <div>
              <dt className="text-[0.75rem] font-semibold text-ink">Why it fits</dt>
              <dd className="mt-1 text-[0.875rem] leading-relaxed text-ink-2">{loc.why_it_fits}</dd>
            </div>
            <div>
              <dt className="text-[0.75rem] font-semibold text-ink">What to shoot</dt>
              <dd className="mt-1 text-[0.875rem] leading-relaxed text-ink-2">{loc.what_to_shoot}</dd>
            </div>
          </dl>
          {checklist(loc.check_before_booking).length > 0 ? (
            <div className="mt-auto pt-5">
              <div className="rounded-md border border-dashed border-warn-line bg-warn-soft/70 px-4 py-3.5">
                <p className="text-[0.6875rem] font-semibold tracking-[0.12em] text-warn uppercase">Check before booking</p>
                <ul className="mt-2 space-y-1.5">
                  {checklist(loc.check_before_booking).map((c, j) => (
                    <li key={j} className="flex gap-2.5 text-[0.875rem] leading-snug text-ink-2">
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
    <span className="inline-flex items-center rounded-full border border-ink/80 px-2 py-0.5 text-[0.6875rem] font-semibold tracking-[0.04em] text-ink uppercase">
      Must
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-dashed border-line-strong px-2 py-0.5 text-[0.6875rem] font-medium tracking-[0.04em] text-muted uppercase">
      Nice
    </span>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const dash = (s: string) => (s && s.trim() ? s : "—");

export function ShotTotals({ shots }: { shots: Shot[] }) {
  const t = shotTotals(shots);
  const cells = [
    { label: "Must-have", value: formatMinutes(t.must), sub: `${t.mustCount} ${t.mustCount === 1 ? "shot" : "shots"}` },
    {
      label: "Nice-to-have",
      value: formatMinutes(t.nice),
      sub: `${t.count - t.mustCount} ${t.count - t.mustCount === 1 ? "shot" : "shots"}`,
    },
    { label: "Total", value: formatMinutes(t.total), sub: `${t.count} ${t.count === 1 ? "shot" : "shots"}`, key: true },
  ];
  const mustShare = t.total > 0 ? Math.round((t.must / t.total) * 100) : 0;
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <dl className="grid grid-cols-3 divide-x divide-line" data-testid="shot-totals">
        {cells.map((c) => (
          <div key={c.label} className={`min-w-0 px-2.5 py-3.5 sm:px-5 sm:py-4 ${c.key ? "bg-surface" : ""}`}>
            <dt className="flex items-center gap-1.5 text-[0.625rem] font-semibold tracking-[0.08em] whitespace-nowrap text-muted uppercase sm:text-[0.6875rem]">
              {c.key ? null : (
                <span
                  aria-hidden
                  className={`hidden h-2 w-2 rounded-full sm:inline-block ${
                    c.label === "Must-have" ? "bg-ink" : "border border-dashed border-muted"
                  }`}
                />
              )}
              {c.label}
            </dt>
            <dd className="mt-1.5 font-serif text-[1.0625rem] leading-tight font-medium whitespace-nowrap text-ink tabular-nums sm:text-[1.625rem]">
              {c.value}
            </dd>
            <dd className="mt-1.5 text-[0.75rem] text-muted tabular-nums">{c.sub}</dd>
          </div>
        ))}
      </dl>
      {/* Share of shoot time that is must-have. */}
      <div aria-hidden className="flex h-1 bg-line">
        <span className="bg-ink" style={{ width: `${mustShare}%` }} />
      </div>
    </div>
  );
}

export function ShotListView({ shots }: { shots: Shot[] }) {
  const groups = groupShotsByScene(shots);
  if (shots.length === 0) return <p className="text-sm text-muted">No shots listed.</p>;
  return (
    <div className="space-y-6">
      <ShotTotals shots={shots} />

      {/* Desktop: one table, grouped by scene */}
      <table className="hidden w-full border-collapse text-left text-[0.875rem] lg:table">
        <caption className="sr-only">Shot list grouped by scene</caption>
        <thead>
          <tr className="border-b border-ink text-[0.6875rem] font-semibold tracking-[0.1em] text-muted uppercase">
            <th scope="col" className="w-12 py-2.5 pr-3 font-semibold">#</th>
            <th scope="col" className="py-2.5 pr-4 font-semibold">Shot</th>
            <th scope="col" className="w-[13%] py-2.5 pr-4 font-semibold">Talent</th>
            <th scope="col" className="w-[13%] py-2.5 pr-4 font-semibold">Product</th>
            <th scope="col" className="w-[13%] py-2.5 pr-4 font-semibold">Props</th>
            <th scope="col" className="w-20 py-2.5 pr-4 text-right font-semibold">Time</th>
            <th scope="col" className="w-20 py-2.5 font-semibold">Priority</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.scene}>
            <tr>
              <th scope="rowgroup" colSpan={7} className="bg-surface px-3 py-2 text-left">
                <span className="font-serif text-[1.0625rem] font-medium text-ink">{g.scene}</span>
                <span className="ml-3 text-[0.75rem] font-normal text-muted">
                  {g.shots.length} {g.shots.length === 1 ? "shot" : "shots"} · {formatMinutes(g.minutes)}
                </span>
              </th>
            </tr>
            {g.shots.map(({ shot, detail }) => (
              <tr key={shot.number} data-shot-row className="border-b border-line align-top">
                <td className="py-3 pr-3 pl-3 font-serif text-[1rem] text-muted tabular-nums">{pad(shot.number)}</td>
                <td className="py-3 pr-4">
                  <p className="font-medium text-ink">{dash(shot.action)}</p>
                  <p className="mt-0.5 text-[0.8125rem] text-muted">
                    {[shot.framing, detail].filter(Boolean).join(" · ") || "—"}
                  </p>
                </td>
                <td className="py-3 pr-4 text-ink-2">{dash(shot.talent)}</td>
                <td className="py-3 pr-4 text-ink-2">{dash(shot.product)}</td>
                <td className="py-3 pr-4 text-ink-2">{dash(shot.props)}</td>
                <td className="py-3 pr-4 text-right whitespace-nowrap text-ink-2 tabular-nums">{shot.est_minutes} min</td>
                <td className="py-3">
                  <PriorityBadge priority={shot.priority} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>

      {/* Mobile and tablet: one card per shot */}
      <div className="space-y-6 lg:hidden" data-testid="shot-cards">
        {groups.map((g) => (
          <section key={g.scene} aria-label={g.scene}>
            <h3 className="mb-2.5 flex items-baseline justify-between gap-3 border-b border-line pb-2">
              <span className="font-serif text-[1.125rem] font-medium">{g.scene}</span>
              <span className="text-[0.75rem] whitespace-nowrap text-muted">
                {g.shots.length} {g.shots.length === 1 ? "shot" : "shots"} · {formatMinutes(g.minutes)}
              </span>
            </h3>
            <ul className="space-y-2.5">
              {g.shots.map(({ shot, detail }) => (
                <li key={shot.number} data-shot-card className="card p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-serif text-[1.125rem] leading-none text-muted tabular-nums">{pad(shot.number)}</span>
                    <span className="flex items-center gap-2">
                      <span className="text-[0.8125rem] text-ink-2 tabular-nums">{shot.est_minutes} min</span>
                      <PriorityBadge priority={shot.priority} />
                    </span>
                  </div>
                  <p className="mt-2.5 font-medium leading-snug text-ink">{dash(shot.action)}</p>
                  <p className="mt-0.5 text-[0.8125rem] text-muted">
                    {[shot.framing, detail].filter(Boolean).join(" · ") || "—"}
                  </p>
                  <dl className="mt-3 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-line pt-3 text-[0.8125rem]">
                    <dt className="text-muted">Talent</dt>
                    <dd className="text-ink-2">{dash(shot.talent)}</dd>
                    <dt className="text-muted">Product</dt>
                    <dd className="text-ink-2">{dash(shot.product)}</dd>
                    <dt className="text-muted">Props</dt>
                    <dd className="text-ink-2">{dash(shot.props)}</dd>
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
    <div className={`overflow-hidden rounded-lg border ${pass ? "border-ok-line" : "border-warn-line"}`}>
      <div className={`flex items-start gap-3 px-4 py-4 sm:px-5 ${pass ? "bg-ok-soft" : "bg-warn-soft"}`}>
        <span
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
            pass ? "bg-ok text-paper" : "bg-warn text-paper"
          }`}
        >
          {pass ? <CheckIcon size={16} strokeWidth={2.2} /> : <AlertIcon size={15} strokeWidth={2} />}
        </span>
        <div>
          <p className={`font-semibold ${pass ? "text-ok" : "text-warn"}`}>
            {pass ? "Passes the brand check" : "Flagged by the Brand Guardian"}
          </p>
          <p className="mt-0.5 text-[0.875rem] text-ink-2">
            {n === 0
              ? "No notes. The plan reads as on-brand."
              : `${n} ${n === 1 ? "note" : "notes"} to ${pass ? "consider" : "resolve before the shoot"}.`}
          </p>
        </div>
      </div>
      {n > 0 ? (
        <ol className="divide-y divide-line bg-paper">
          {check.notes.map((note, i) => (
            <li key={i} className="grid gap-1.5 px-4 py-4 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-6 sm:px-5">
              <p className="text-[0.75rem] font-semibold tracking-[0.06em] text-ink uppercase sm:pt-0.5">{note.rule}</p>
              <div className="space-y-1.5 text-[0.875rem] leading-relaxed">
                <p className="text-ink">{note.issue}</p>
                {note.suggestion ? (
                  <p className="flex gap-2 text-ink-2">
                    <ArrowRightIcon size={15} className="mt-[0.2rem] shrink-0 text-muted" />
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
