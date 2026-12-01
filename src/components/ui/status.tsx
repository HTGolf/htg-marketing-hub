import type { Status } from "@/lib/constants";

export const STATUS_DOT: Record<Status, string> = {
  Idea: "bg-status-idea",
  Planned: "bg-status-planned",
  Shooting: "bg-status-shooting",
  Editing: "bg-status-editing",
  Live: "bg-status-live",
};

export function StatusDot({ status, className = "" }: { status: Status; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-[7px] w-[7px] shrink-0 rounded-full ${STATUS_DOT[status] ?? "bg-muted"} ${className}`}
    />
  );
}

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className="pill">
      <StatusDot status={status} />
      {status}
    </span>
  );
}

/**
 * How far an item's shoot plan has got: four segments (concept, locations, shot list, brand check)
 * and a short line naming what is missing, or saying the plan is ready.
 */
export function PlanProgress({
  concept,
  locations,
  shots,
  check,
  flagged = false,
  compact = false,
}: {
  concept: boolean;
  locations: boolean;
  shots: boolean;
  check: boolean;
  /** The brand check exists and flagged the plan. */
  flagged?: boolean;
  /** Phones: "2 of 4" instead of the full sentence. */
  compact?: boolean;
}) {
  const parts = [
    { on: concept, label: "Concept" },
    { on: locations, label: "Locations" },
    { on: shots, label: "Shot list" },
    { on: check, label: "Brand check" },
  ];
  const done = parts.filter((p) => p.on).length;
  const complete = done === parts.length;
  const missing = parts.filter((p) => !p.on).map((p) => p.label.toLowerCase());
  const summary =
    done === 0 ? "Not started" : complete ? (flagged ? "Brand check flagged" : "Plan ready") : `Needs ${missing.join(", ")}`;
  const tone = complete ? (flagged ? "text-warn" : "text-good") : done === 0 ? "text-muted" : "text-fg-2";
  const segment = (on: boolean, i: number) =>
    !on ? "bg-panel-hi" : i === 3 && flagged ? "bg-warn" : complete && !flagged ? "bg-good" : "bg-fg-2";
  return (
    <span className={`flex min-w-0 ${compact ? "items-center gap-2" : "flex-col gap-1.5"}`} title={summary}>
      <span aria-hidden className="flex shrink-0 gap-[3px]">
        {parts.map((p, i) => (
          <span key={p.label} className={`h-1 rounded-full ${compact ? "w-3.5" : "w-6"} ${segment(p.on, i)}`} />
        ))}
      </span>
      <span className={`min-w-0 text-[0.75rem] leading-snug font-medium ${tone}`}>
        {compact ? (
          <>
            <span aria-hidden className="whitespace-nowrap">
              {complete ? (flagged ? "Flagged" : "Ready") : `${done} of ${parts.length}`}
            </span>
            <span className="sr-only">{summary}</span>
          </>
        ) : (
          summary
        )}
      </span>
    </span>
  );
}
