import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityList } from "@/components/agents/activity";
import { TIER_LABEL } from "@/components/agents/agent-card";
import { HandoffButton } from "@/components/agents/handoff";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { FlashToast } from "@/components/ui/toast";
import { isAiConfigured } from "@/lib/ai/run";
import { activityLabel } from "@/lib/assistant/view";
import { buildChangeSummary } from "@/lib/assistant/summary";
import { MAX_RUN_TOKENS, MAX_STEPS } from "@/lib/agents/budget";
import { scheduledRunsStatus } from "@/lib/agents/config";
import { AGENTS, isAgentId, unavailableReason } from "@/lib/agents/registry";
import { WEEKDAY_NAMES, describeSchedule, nextRunDate } from "@/lib/agents/schedule";
import { AGENTS_SETUP_MESSAGE, AgentsMissingError, agentSpendThisMonth, itemTitles, lastScheduledRuns, listRuns, loadSettings } from "@/lib/agents/store";
import { formatCost } from "@/lib/agents/view";
import { formatBudget, formatLongDay } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { saveAgentSettings } from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: isAgentId(id) ? `${AGENTS[id].name} agent` : "Agent" };
}

function Row({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card grid gap-5 p-5 sm:p-7 md:grid-cols-[13rem_minmax(0,1fr)] md:gap-10">
      <div>
        <h2 className="text-[1.0625rem] font-semibold tracking-[-0.02em]">{title}</h2>
        {hint ? <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted">{hint}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Saved settings and runs only: this page never calls a model. */
export default async function AgentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  if (!isAgentId(id)) notFound();
  const { error } = await searchParams;
  const agent = AGENTS[id];
  const off = unavailableReason(agent);
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const scheduled = scheduledRunsStatus();
  const aiReady = isAiConfigured();

  let loaded;
  try {
    const [settings, spend, runs, last] = await Promise.all([
      loadSettings(supabase, id),
      agentSpendThisMonth(supabase),
      listRuns(supabase, { agentId: id, limit: 20 }),
      lastScheduledRuns(supabase, id),
    ]);
    loaded = { settings, spent: spend[id], runs, last: last.last, titles: await itemTitles(supabase, runs.map((r) => r.item_id)) };
  } catch (e) {
    if (!(e instanceof AgentsMissingError)) throw e;
    loaded = null;
  }

  const back = (
    <Link href="/agents" className="link-arrow mb-4">
      <ArrowLeftIcon size={15} />
      Agents
    </Link>
  );
  if (!loaded) {
    return (
      <div>
        {back}
        <PageHeader eyebrow="Agent" title={agent.name} description={agent.job} />
        <Banner tone="info" role="status">
          <span data-testid="agents-setup">{AGENTS_SETUP_MESSAGE}</span>
        </Banner>
      </div>
    );
  }
  const { settings: s } = loaded;
  const next = s.enabled && !off ? nextRunDate({ schedule: s.schedule, enabled: s.enabled, scheduleSetAt: s.scheduleSetAt, lastScheduledAt: loaded.last?.created_at ?? null, now: new Date() }) : null;

  return (
    <div className="max-w-5xl space-y-3">
      <Suspense>
        <FlashToast message="Agent settings saved" />
      </Suspense>
      {back}
      <PageHeader
        eyebrow="Agent"
        title={agent.name}
        description={off ? `${agent.job} ${off}.` : agent.job}
        actions={off ? null : <HandoffButton agentId={id} className="btn-primary" label="Start a run" disabled={!aiReady || !s.enabled} />}
      />
      {off ? (
        <Banner tone="info" role="status">
          <span data-testid="agent-unavailable">
            {off}. This agent is listed so its place is ready; it turns on when its data source is connected.
          </span>
        </Banner>
      ) : null}

      <Row title="Settings" hint="Scheduled runs happen once a day, early morning Los Angeles time, and are skipped at no cost when nothing changed since the last one.">
        <form action={saveAgentSettings} className="space-y-5" data-testid="agent-settings">
          <input type="hidden" name="agentId" value={id} />
          <fieldset disabled={Boolean(off)} className="space-y-5 disabled:opacity-60">
            <label className="flex items-center gap-3 text-[0.9375rem] text-fg">
              <input type="checkbox" name="enabled" defaultChecked={s.enabled} className="h-4 w-4 accent-[var(--brand)]" />
              Agent is on
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="schedule" className="label">
                  Schedule
                </label>
                <select id="schedule" name="schedule" defaultValue={s.schedule.kind} className="field">
                  <option value="off">Off (on demand only)</option>
                  <option value="daily">Every day</option>
                  <option value="weekly">Once a week</option>
                </select>
                {agent.suggestedSchedule && s.schedule.kind === "off" ? (
                  <p className="hint" data-testid="agent-suggested-schedule">
                    Suggested: {describeSchedule(agent.suggestedSchedule).toLowerCase()}. Off until you turn it on.
                  </p>
                ) : null}
              </div>
              <div>
                <label htmlFor="weekday" className="label">
                  Day (weekly)
                </label>
                <select id="weekday" name="weekday" defaultValue={s.schedule.kind === "weekly" ? String(s.schedule.weekday) : String(agent.suggestedSchedule?.kind === "weekly" ? agent.suggestedSchedule.weekday : 1)} className="field">
                  {WEEKDAY_NAMES.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="budget" className="label">
                Monthly budget (USD)
              </label>
              <div className="relative max-w-56">
                <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">
                  $
                </span>
                <input id="budget" name="budget" type="number" inputMode="decimal" min={0} step="0.5" required defaultValue={s.budgetUsd} className="field pl-7 tabular-nums" />
              </div>
              <p className="hint">
                Spent this month: <span data-testid="agent-spend">{formatCost(loaded.spent)}</span> of {formatBudget(s.budgetUsd)}. Inside the overall cap in Settings; a run
                stops cleanly before a step that would go over either.
              </p>
            </div>
          </fieldset>
          {!scheduled.ready && s.schedule.kind !== "off" ? (
            <Banner tone="info">Scheduled runs are off on this deployment ({scheduled.missing.join(", ")} not set). The schedule is saved and starts once they are.</Banner>
          ) : null}
          <p className="text-[0.8125rem] text-muted" data-testid="agent-next">
            Next scheduled run: {next ? `${formatLongDay(next)}, early morning` : s.enabled ? "none (on demand only)" : "none (agent is off)"}
          </p>
          {error ? (
            <Banner tone="error" role="alert">
              {error}
            </Banner>
          ) : null}
          {off ? null : <SubmitButton pendingText="Saving…">Save settings</SubmitButton>}
        </form>
      </Row>

      <Row title="What it can do" hint="Defined in the hub's code. Reading is free to do; changes only ever become proposals for the team.">
        <dl className="space-y-4 text-[0.875rem]">
          <div>
            <dt className="eyebrow">Looks at</dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {agent.readTools.map((t) => (
                <span key={t} className="pill">
                  {activityLabel(t, {}).replace(/ · .*$/, "")}
                </span>
              ))}
            </dd>
          </div>
          <div>
            <dt className="eyebrow">May propose</dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {agent.writeActions.length
                ? agent.writeActions.map((t) => (
                    <span key={t} className="pill">
                      {buildChangeSummary(t, {}).title}
                    </span>
                  ))
                : <span className="text-muted">Nothing; it only reports</span>}
            </dd>
          </div>
          <div>
            <dt className="eyebrow">On a schedule it looks at</dt>
            <dd className="mt-1.5 text-fg-2">{agent.scheduledScope}</dd>
          </div>
          <div>
            <dt className="eyebrow">Limits per run</dt>
            <dd className="mt-1.5 text-fg-2">
              {MAX_STEPS} steps, {MAX_RUN_TOKENS.toLocaleString("en-US")} tokens · {TIER_LABEL[agent.model]}
            </dd>
          </div>
        </dl>
      </Row>

      <section aria-labelledby="runs-heading" className="pt-6">
        <h2 id="runs-heading" className="mb-3.5 px-0.5 text-[0.8125rem] font-semibold tracking-[0.12em] text-fg-2 uppercase">
          Runs
        </h2>
        <ActivityList runs={loaded.runs} titles={loaded.titles} userId={auth.user?.id ?? null} showAgent={false} empty={`${agent.name} hasn't run yet.`} />
      </section>
    </div>
  );
}
