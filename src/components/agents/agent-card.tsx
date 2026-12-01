import Link from "next/link";
import { ArrowRightIcon } from "@/components/ui/icons";
import { formatCost } from "@/lib/agents/view";
import { unavailableReason, type AgentDefinition } from "@/lib/agents/registry";
import { describeSchedule, nextRunDate } from "@/lib/agents/schedule";
import { STATUS_LABEL } from "@/lib/agents/state";
import type { EffectiveSettings } from "@/lib/agents/store";
import type { RunRow } from "@/lib/agents/types";
import { formatBudget, formatLongDay, timeAgo } from "@/lib/format";
import { RunStatusChip } from "./status-chip";

export const TIER_LABEL = { haiku: "Light model", sonnet: "Standard model", opus: "Deep model" } as const;

function nextLabel(agent: AgentDefinition, s: EffectiveSettings, lastScheduled: RunRow | null, scheduledReady: boolean): string {
  if (unavailableReason(agent)) return "—";
  if (!s.enabled) return "Off";
  if (s.schedule.kind === "off") return "On demand only";
  if (!scheduledReady) return "Paused (scheduled runs are off)";
  const next = nextRunDate({ schedule: s.schedule, enabled: s.enabled, scheduleSetAt: s.scheduleSetAt, lastScheduledAt: lastScheduled?.created_at ?? null, now: new Date() });
  return next ? `${formatLongDay(next)}, early morning` : "—";
}

/** One agent on the list: its job, whether it is on, its spend against its budget, last and next run. */
export function AgentCard({
  agent,
  settings,
  spentUsd,
  lastRun,
  lastScheduled,
  scheduledReady,
}: {
  agent: AgentDefinition;
  settings: EffectiveSettings;
  spentUsd: number;
  lastRun: RunRow | null;
  lastScheduled: RunRow | null;
  scheduledReady: boolean;
}) {
  const off = unavailableReason(agent);
  const share = settings.budgetUsd > 0 ? Math.min(1, spentUsd / settings.budgetUsd) : spentUsd > 0 ? 1 : 0;
  const titleId = `agent-${agent.id}`;
  return (
    <article
      aria-labelledby={titleId}
      data-testid={`agent-${agent.id}`}
      data-available={off ? "false" : "true"}
      className={`card flex h-full flex-col p-5 sm:p-6 ${off ? "opacity-75" : ""}`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={titleId} className="text-[1.125rem] font-semibold tracking-[-0.02em] text-fg">
            <Link href={`/agents/${agent.id}`} className="rounded-sm hover:underline hover:decoration-line-bright hover:underline-offset-4">
              {agent.name}
            </Link>
          </h3>
          <p className="mt-1 text-[0.875rem] leading-relaxed text-muted">{agent.job}</p>
        </div>
        {off ? (
          <span className="chip shrink-0" data-tone="neutral" data-testid="agent-coming">
            {off}
          </span>
        ) : settings.enabled ? (
          <span className="chip shrink-0" data-tone="good">
            On
          </span>
        ) : (
          <span className="chip shrink-0" data-tone="neutral">
            Off
          </span>
        )}
      </header>

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 text-[0.8125rem]">
        <div className="col-span-2">
          <dt className="flex items-baseline justify-between gap-2 text-muted">
            <span>Spent this month</span>
            <span className="num text-fg" data-testid="agent-spend">
              {formatCost(spentUsd)} <span className="font-normal text-muted">of {formatBudget(settings.budgetUsd)}</span>
            </span>
          </dt>
          <dd className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel-2" aria-hidden>
            <span className={`block h-full rounded-full ${share >= 1 ? "bg-warn" : "bg-brand-hi"}`} style={{ width: `${Math.round(share * 100)}%` }} />
          </dd>
        </div>
        <div>
          <dt className="text-muted">Schedule</dt>
          <dd className="mt-0.5 text-fg">{off ? "—" : describeSchedule(settings.schedule)}</dd>
        </div>
        <div>
          <dt className="text-muted">Next run</dt>
          <dd className="mt-0.5 text-fg" data-testid="agent-next">
            {nextLabel(agent, settings, lastScheduled, scheduledReady)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-muted">Last run</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-2 text-fg">
            {lastRun ? (
              <>
                <RunStatusChip status={lastRun.status} label={STATUS_LABEL[lastRun.status]} />
                <Link href={`/agents/runs/${lastRun.id}`} className="btn-link text-[0.8125rem]">
                  {timeAgo(lastRun.created_at)}
                </Link>
              </>
            ) : (
              <span className="text-muted">Never</span>
            )}
          </dd>
        </div>
      </dl>

      <footer className="mt-auto flex items-center justify-between gap-3 pt-5">
        <span className="text-[0.75rem] text-muted">{TIER_LABEL[agent.model]}</span>
        <Link href={`/agents/${agent.id}`} className="link-arrow" aria-label={`${agent.name} settings and runs`}>
          Settings and runs
          <ArrowRightIcon size={15} />
        </Link>
      </footer>
    </article>
  );
}
