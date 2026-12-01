import { ActivityList } from "@/components/agents/activity";
import { AgentCard } from "@/components/agents/agent-card";
import { HandoffButton } from "@/components/agents/handoff";
import { ProposalCard } from "@/components/agents/proposal-card";
import { Banner, PageHeader, SectionHeading } from "@/components/ui/page-header";
import { isAiConfigured } from "@/lib/ai/run";
import { scheduledRunsStatus } from "@/lib/agents/config";
import { AGENT_LIST, AGENT_IDS } from "@/lib/agents/registry";
import { AGENTS_SETUP_MESSAGE, AgentsMissingError, agentSpendThisMonth, itemTitles, lastScheduledRuns, listActions, listRuns, loadAllSettings } from "@/lib/agents/store";
import { toActionView } from "@/lib/agents/view";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agents" };

/** Saved results only: this page never calls a model. */
async function load() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  try {
    const [settings, spend, runs, pending, scheduled] = await Promise.all([
      loadAllSettings(supabase),
      agentSpendThisMonth(supabase),
      listRuns(supabase, { limit: 25 }),
      listActions(supabase, { status: "pending", limit: 30 }),
      Promise.all(AGENT_IDS.map((id) => lastScheduledRuns(supabase, id))),
    ]);
    const titles = await itemTitles(supabase, runs.map((r) => r.item_id));
    return { ok: true as const, settings, spend, runs, pending, scheduled, titles, userId: auth.user?.id ?? null };
  } catch (e) {
    if (e instanceof AgentsMissingError) return { ok: false as const, missing: true };
    console.error("[agents] page load failed", e instanceof Error ? e.name : typeof e);
    return { ok: false as const, missing: false };
  }
}

export default async function AgentsPage() {
  const data = await load();
  const scheduled = scheduledRunsStatus();
  const aiReady = isAiConfigured();

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow="Agents"
        title="Agents"
        description="Each agent has one job. Give one an item or a question for an in-depth run, or let it check in on a schedule. Agents read and draft freely; any change they suggest waits here for your approval."
        actions={data.ok ? <HandoffButton className="btn-primary" label="Start a run" disabled={!aiReady} /> : null}
      />

      {!data.ok ? (
        <div className="space-y-6">
          <Banner tone="info" role="status">
            <span data-testid="agents-setup">{data.missing ? AGENTS_SETUP_MESSAGE : "Agents are unavailable right now. Please try again in a minute."}</span>
          </Banner>
          <ul className="grid gap-3 md:grid-cols-2" aria-label="Agents">
            {AGENT_LIST.map((a) => (
              <li key={a.id} className="card p-5">
                <p className="text-[1.0625rem] font-semibold text-fg">{a.name}</p>
                <p className="mt-1 text-[0.875rem] leading-relaxed text-muted">{a.requires?.note ?? a.job}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          {!aiReady ? <Banner tone="warn">AI isn&apos;t connected yet, so agents can&apos;t run. Add ANTHROPIC_API_KEY in Vercel and redeploy.</Banner> : null}
          {!scheduled.ready ? (
            <Banner tone="info" role="status">
              <span data-testid="schedule-off-note">
                Scheduled runs are off: {scheduled.missing.join(" and ")} {scheduled.missing.length > 1 ? "aren't" : "isn't"} set in Vercel. Runs you start
                yourself still work. See the README under &ldquo;Agents&rdquo;.
              </span>
            </Banner>
          ) : null}

          <section aria-labelledby="agents-heading">
            <SectionHeading id="agents-heading" title="Your agents" aside="Spend resets on the 1st (UTC)" />
            <ul className="grid gap-3 md:grid-cols-2" data-testid="agent-list">
              {AGENT_LIST.map((a, i) => (
                <li key={a.id}>
                  <AgentCard
                    agent={a}
                    settings={data.settings[a.id]}
                    spentUsd={data.spend[a.id]}
                    lastRun={data.runs.find((r) => r.agent_id === a.id) ?? null}
                    lastScheduled={data.scheduled[i].last}
                    scheduledReady={scheduled.ready}
                  />
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="approvals-heading" data-testid="approvals">
            <SectionHeading
              id="approvals-heading"
              title="Waiting for approval"
              badge={data.pending.length ? <span className="chip" data-tone="brand">{data.pending.length}</span> : null}
            />
            {data.pending.length ? (
              <div className="grid gap-3 lg:grid-cols-2">
                {data.pending.map((a) => (
                  <ProposalCard key={a.id} action={toActionView(a)} showRun />
                ))}
              </div>
            ) : (
              <p className="card px-5 py-4 text-[0.875rem] text-muted" data-testid="approvals-empty">
                Nothing is waiting. Changes agents suggest show up here for anyone on the team to approve or dismiss.
              </p>
            )}
          </section>

          <section aria-labelledby="activity-heading">
            <SectionHeading id="activity-heading" title="Activity" aside="The last 25 runs" />
            <ActivityList runs={data.runs} titles={data.titles} userId={data.userId} />
          </section>
        </>
      )}
    </div>
  );
}
