import Link from "next/link";
import { ArrowRightIcon } from "@/components/ui/icons";
import { AGENTS } from "@/lib/agents/registry";
import { STATUS_LABEL } from "@/lib/agents/state";
import type { RunRow } from "@/lib/agents/types";
import { formatCost, formatDuration } from "@/lib/agents/view";
import { timeAgo } from "@/lib/format";
import { RunStatusChip } from "./status-chip";

const firstLine = (s: string, max = 110) => {
  const t = s.replace(/^Scheduled (review|drafts): /, "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Recent runs across agents: status, what it was about, when, how long, what it cost, and a link to the report. */
export function ActivityList({
  runs,
  titles = {},
  userId = null,
  showAgent = true,
  empty = "No runs yet. Start one from an item, the assistant or the button above.",
}: {
  runs: RunRow[];
  titles?: Record<string, string>;
  userId?: string | null;
  showAgent?: boolean;
  empty?: string;
}) {
  if (!runs.length) {
    return (
      <p className="card px-5 py-4 text-[0.875rem] text-muted" data-testid="activity-empty">
        {empty}
      </p>
    );
  }
  return (
    <ol className="card divide-y divide-line overflow-hidden" data-testid="activity">
      {runs.map((r) => {
        const who = r.trigger === "schedule" ? "Scheduled" : r.created_by && r.created_by === userId ? "You" : (r.created_by_name ?? "Someone");
        return (
          <li key={r.id} data-testid="activity-row" data-status={r.status} data-agent={r.agent_id}>
            <Link
              href={`/agents/runs/${r.id}`}
              className="group grid gap-x-4 gap-y-1.5 px-4 py-3.5 transition-colors duration-200 hover:bg-panel-2 sm:px-5 md:grid-cols-[7rem_minmax(0,1fr)_auto] md:items-center"
            >
              <span className="flex items-center gap-2">
                {showAgent ? <span className="text-[0.875rem] font-semibold text-fg">{AGENTS[r.agent_id]?.name ?? r.agent_id}</span> : null}
                <span className="md:hidden">
                  <RunStatusChip status={r.status} label={STATUS_LABEL[r.status]} />
                </span>
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[0.875rem] text-fg-2">
                  {r.item_id && titles[r.item_id] ? <span className="text-fg">{titles[r.item_id]}: </span> : null}
                  {firstLine(r.task)}
                </span>
                <span className="mt-0.5 block text-[0.75rem] text-muted">
                  {who} · {timeAgo(r.created_at)} · {formatDuration(r.started_at, r.finished_at)} · {formatCost(Number(r.cost_usd) || 0)}
                </span>
              </span>
              <span className="hidden items-center gap-3 md:flex">
                <RunStatusChip status={r.status} label={STATUS_LABEL[r.status]} />
                <ArrowRightIcon size={15} className="text-faint transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:text-fg" />
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
