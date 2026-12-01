"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertIcon, ChatIcon, CheckIcon, SparkIcon } from "@/components/ui/icons";
import { Banner } from "@/components/ui/page-header";
import { isTerminal } from "@/lib/agents/state";
import type { LogLine, RunView } from "@/lib/agents/types";
import { formatCost, formatDuration } from "@/lib/agents/view";
import { timeAgo } from "@/lib/format";
import { Markdown } from "@/lib/markdown";
import { ProposalCard } from "./proposal-card";
import { RunStatusChip } from "./status-chip";

function LogRow({ line }: { line: LogLine }) {
  if (line.kind === "text") {
    return <p className="ml-7 border-l border-line pl-3 text-[0.8125rem] leading-relaxed text-fg-2">{line.label}</p>;
  }
  const tone = line.failed ? "text-bad" : line.kind === "proposal" ? "text-brand-hi" : line.kind === "step" ? "text-fg" : "text-muted";
  return (
    <p className={`flex items-start gap-2 font-mono text-[0.75rem] tracking-[0.02em] ${tone}`} data-testid="run-log-line" data-kind={line.kind}>
      <span
        className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full border ${line.failed ? "border-bad-line" : line.kind === "step" ? "border-brand-line" : "border-line-strong"}`}
      >
        {line.kind === "step" ? <SparkIcon size={11} /> : line.failed ? <AlertIcon size={11} /> : <CheckIcon size={12} />}
      </span>
      <span className="min-w-0 break-words">{line.label}</span>
    </p>
  );
}

function Working({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 font-mono text-[0.75rem] text-muted" data-testid="run-working">
      <span className="flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-hi" style={{ animationDelay: `${i * 180}ms` }} />
        ))}
      </span>
      {label}
    </p>
  );
}

/**
 * A run as it happens, then its report. While the run is unfinished this page advances it one step at a time
 * (each request is one model call and its lookups) and shows the step log as it grows. A finished run is only
 * read: reopening it never calls a model.
 */
export function RunLive({ initial, aiConfigured }: { initial: RunView; aiConfigured: boolean }) {
  const [run, setRun] = useState<RunView>(initial);
  const [error, setError] = useState<string | null>(null);
  const runId = initial.id;
  const startsOpen = !isTerminal(initial.status) && aiConfigured;
  const [advancing, setAdvancing] = useState(startsOpen);

  // Advance one step per request until the run finishes. Each mount has its own token, so a loop from an
  // earlier render stops as soon as the page moves on.
  useEffect(() => {
    if (!startsOpen) return;
    const token = { stopped: false };
    const step = async (guard: number): Promise<void> => {
      if (token.stopped) return;
      let done = guard >= 40;
      try {
        if (!done) {
          const res = await fetch(`/api/agents/runs/${runId}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "advance" }),
          });
          const data = (await res.json().catch(() => ({}))) as RunView & { busy?: boolean; error?: string };
          if (token.stopped) return;
          if (!res.ok) {
            setError(data.error ?? "The run couldn't continue. Reload to try again.");
            done = true;
          } else {
            setRun(data);
            done = isTerminal(data.status);
            // Someone else (another tab, the cron) holds this step: check back shortly.
            if (!done && data.busy) await new Promise((r) => setTimeout(r, 2500));
          }
        }
      } catch {
        if (token.stopped) return;
        setError("Lost the connection. Reload the page to carry on; the run keeps its progress.");
        done = true;
      }
      if (done) setAdvancing(false);
      else await step(guard + 1);
    };
    const timer = setTimeout(() => void step(0), 0);
    return () => {
      token.stopped = true;
      clearTimeout(timer);
    };
  }, [startsOpen, runId]);

  const finished = isTerminal(run.status);
  const pending = run.actions.filter((a) => a.status === "pending").length;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8" data-testid="run" data-status={run.status}>
      <div className="min-w-0 space-y-6">
        <section className="card p-5 sm:p-6" aria-labelledby="run-task">
          <p id="run-task" className="eyebrow">
            The job
          </p>
          <p className="mt-2 text-[0.9375rem] leading-relaxed whitespace-pre-line text-fg" data-testid="run-task">
            {run.task}
          </p>
          {run.itemId ? (
            <p className="mt-3 text-[0.8125rem] text-muted">
              Item:{" "}
              <Link href={`/items/${run.itemId}`} className="btn-link text-[0.8125rem]">
                {run.itemTitle ?? "Open the item"}
              </Link>
            </p>
          ) : null}
        </section>

        {run.status === "skipped" || run.status === "budget_reached" || run.status === "failed" ? (
          <Banner tone={run.status === "skipped" ? "info" : run.status === "budget_reached" ? "warn" : "error"} role="status">
            <span data-testid="run-note">{run.note ?? run.statusLabel}</span>
            {run.status === "budget_reached" ? (
              <>
                {" "}
                <Link href={`/agents/${run.agentId}`} className="font-semibold underline underline-offset-2">
                  Agent settings
                </Link>
              </>
            ) : null}
          </Banner>
        ) : null}

        {run.report ? (
          <section aria-labelledby="report-heading" className="card overflow-hidden" data-testid="run-report">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <h2 id="report-heading" className="text-[1.125rem] font-semibold tracking-[-0.02em]">
                Report
              </h2>
              <Link
                href={`/assistant?q=${encodeURIComponent(`About the ${run.agentName} agent's report (run ${run.id}): `)}`}
                className="btn-ghost btn-sm"
                data-testid="ask-about-report"
              >
                <ChatIcon size={16} />
                Ask about this report
              </Link>
            </header>
            <div className="space-y-5 px-5 py-5 sm:px-6">
              <div data-testid="report-summary">
                <Markdown source={run.report.summary} shift={2} className="md" />
              </div>
              {run.report.findings.length ? (
                <ol className="space-y-3">
                  {run.report.findings.map((f, i) => (
                    <li key={i} className="well px-4 py-3.5" data-testid="report-finding">
                      <h3 className="text-[0.9375rem] font-semibold text-fg">{f.title}</h3>
                      <div className="mt-1.5">
                        <Markdown source={f.detail} shift={3} className="md" />
                      </div>
                      <p className="mt-2 text-[0.75rem] text-muted">
                        <span className="font-semibold">From:</span> {f.source}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : null}
              {run.report.next_steps ? (
                <p className="text-[0.875rem] leading-relaxed text-fg-2">
                  <span className="font-semibold text-fg">Next: </span>
                  {run.report.next_steps}
                </p>
              ) : null}
            </div>
          </section>
        ) : null}

        {run.actions.length ? (
          <section aria-labelledby="proposals-heading" className="space-y-3">
            <h2 id="proposals-heading" className="text-[0.8125rem] font-semibold tracking-[0.12em] text-fg-2 uppercase">
              Proposed changes {pending ? <span className="chip ml-1" data-tone="brand">{pending} waiting</span> : null}
            </h2>
            <p className="text-[0.8125rem] text-muted">Nothing here has been changed. Approve to make a change exactly as shown, or dismiss it.</p>
            {run.actions.map((a) => (
              <ProposalCard key={a.id} action={a} />
            ))}
          </section>
        ) : null}
      </div>

      <aside className="min-w-0 space-y-4 lg:sticky lg:top-[6.25rem] lg:self-start">
        <section className="card p-5" aria-labelledby="steps-heading">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id="steps-heading" className="text-[0.8125rem] font-semibold tracking-[0.12em] text-fg-2 uppercase">
              Steps
            </h2>
            <RunStatusChip status={run.status} label={run.statusLabel} />
          </div>
          <div className="space-y-2.5" aria-live="polite" data-testid="run-log">
            {run.log.length === 0 && finished ? <p className="text-[0.8125rem] text-muted">No steps were needed.</p> : null}
            {run.log.map((line) => (
              <LogRow key={line.id} line={line} />
            ))}
            {!finished && advancing ? <Working label={run.steps === 0 ? "Starting…" : `Working on step ${run.steps + 1}…`} /> : null}
            {!finished && !advancing && !aiConfigured ? <p className="text-[0.8125rem] text-muted">AI isn&apos;t connected, so this run can&apos;t continue.</p> : null}
          </div>
          {error ? (
            <p role="alert" className="mt-4 text-[0.8125rem] text-bad">
              {error}
            </p>
          ) : null}
        </section>
        <dl className="card grid grid-cols-2 gap-x-4 gap-y-3 p-5 text-[0.8125rem]">
          <div>
            <dt className="text-muted">Steps</dt>
            <dd className="num text-fg" data-testid="run-steps">
              {run.steps} of {run.maxSteps}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Cost</dt>
            <dd className="num text-fg" data-testid="run-cost">
              {formatCost(run.costUsd)}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Started</dt>
            <dd className="text-fg">{timeAgo(run.startedAt ?? run.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-muted">Took</dt>
            <dd className="text-fg">{formatDuration(run.startedAt, run.finishedAt)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted">By</dt>
            <dd className="text-fg">{run.by ?? "—"}</dd>
          </div>
        </dl>
      </aside>
    </div>
  );
}
