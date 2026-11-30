import type { Status } from "@/lib/constants";

export const STATUS_DOT: Record<Status, string> = {
  Idea: "bg-status-idea",
  Planned: "bg-status-planned",
  Shooting: "bg-status-shooting",
  Editing: "bg-status-editing",
  Live: "bg-status-live",
};

export function StatusDot({ status, className = "" }: { status: Status; className?: string }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[status] ?? "bg-muted"} ${className}`} />;
}

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className="pill">
      <StatusDot status={status} />
      {status}
    </span>
  );
}

/** Four small marks showing which generated sections an item already has. */
export function SectionMarks({
  concept,
  locations,
  shots,
  check,
}: {
  concept: boolean;
  locations: boolean;
  shots: boolean;
  check: boolean;
}) {
  const marks = [
    { on: concept, label: "Concept", short: "C" },
    { on: locations, label: "Locations", short: "L" },
    { on: shots, label: "Shot list", short: "S" },
    { on: check, label: "Brand check", short: "B" },
  ];
  const ready = marks.filter((m) => m.on);
  const summary = ready.length === 0 ? "No sections yet" : `Ready: ${ready.map((m) => m.label).join(", ")}`;
  return (
    <span className="inline-flex items-center gap-1" title={summary}>
      <span className="sr-only">{summary}</span>
      {marks.map((m) => (
        <span
          key={m.short}
          aria-hidden
          className={`flex h-5 w-5 items-center justify-center rounded-[4px] text-[0.625rem] font-semibold ${
            m.on ? "bg-ink text-paper" : "border border-dashed border-line-strong text-muted"
          }`}
        >
          {m.short}
        </span>
      ))}
    </span>
  );
}
