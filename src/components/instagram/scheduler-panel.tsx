"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckIcon, ClockIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import type { SchedulingView } from "@/lib/instagram/scheduler";
import { withinPhrase } from "@/lib/instagram/time";

function ago(iso: string | null, now: number): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 90) return "just now";
  const m = Math.round(s / 60);
  if (m < 90) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} hours ago`;
  return `${Math.round(h / 24)} days ago`;
}

/**
 * Whether scheduled posts go out on time, and the switch for on-time publishing (the Supabase job that checks every
 * minute). Shows what is missing instead of a button that can't work.
 */
export function SchedulerPanel({ scheduling, now }: { scheduling: SchedulingView; now: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { state } = scheduling;
  const onTime = scheduling.source === "supabase";

  async function toggle(on: boolean) {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/instagram/scheduler", { method: on ? "POST" : "DELETE" }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    setBusy(false);
    if (!res?.ok) {
      setError(body?.error ?? "Couldn't reach the hub. Check your connection.");
      return;
    }
    toast.success(on ? "On-time publishing is on" : "On-time publishing is off");
    router.refresh();
  }

  let title: string;
  let text: string;
  if (!scheduling.ready) {
    title = "Scheduling is off";
    text = `${scheduling.missing.join(" and ")} ${scheduling.missing.length > 1 ? "aren't" : "isn't"} set in Vercel, so nothing can go out on its own. You can still plan posts and use Publish now.`;
  } else if (onTime) {
    title = "Posts go out on time";
    text = `Scheduled posts publish automatically within ${withinPhrase(scheduling.everyMinutes ?? 1)} of their time. Last check ${ago(state.lastCheckAt, Date.parse(now))}${
      state.enabledByName ? `; turned on by ${state.enabledByName}` : ""
    }.`;
  } else if (state.enabled && scheduling.stale) {
    title = "On-time publishing has stopped checking in";
    text = `It is turned on, but the hub last heard from it ${ago(state.lastCheckAt, Date.parse(now))}. Until it does, posts go out at the daily check. Turn it off and on again; if that doesn't help, check Supabase (Integrations, Cron) for errors.`;
  } else if (scheduling.everyMinutes) {
    title = "Posts go out on time";
    text = `An outside scheduler calls the publisher, so scheduled posts go out within ${withinPhrase(scheduling.everyMinutes)} of their time.`;
  } else {
    title = "Posts go out once a day";
    text = "Right now the publisher runs once a day (about 8 am), so a post scheduled for 3 pm goes out the next morning. Turn on on-time publishing to post at the exact time you pick.";
  }
  const good = scheduling.ready && (onTime || (!state.enabled && Boolean(scheduling.everyMinutes)));

  return (
    <section className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6" aria-labelledby="sched-h" data-testid="scheduler-panel" data-state={onTime ? "on" : state.enabled ? "stale" : "off"}>
      <span
        aria-hidden
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${good ? "bg-good-wash text-good" : "bg-warn-wash text-warn"}`}
      >
        {good ? <CheckIcon size={18} strokeWidth={2.2} /> : <ClockIcon size={18} />}
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="sched-h" className="text-[0.9375rem] font-semibold text-fg">
          {title}
        </h2>
        <p className="mt-1 text-[0.8125rem] leading-relaxed text-fg-2" data-testid="scheduler-text">
          {text}
        </p>
        {scheduling.ready && !state.migrated ? (
          <p className="mt-1 text-[0.8125rem] text-muted" data-testid="scheduler-setup">
            To turn it on, run migration 0014 (instagram planner) in Supabase first.
          </p>
        ) : null}
        {error ? (
          <p className="mt-2 text-[0.8125rem] text-bad" role="alert" data-testid="scheduler-error">
            {error}
          </p>
        ) : null}
      </div>
      {scheduling.ready && state.migrated ? (
        state.enabled ? (
          <div className="flex shrink-0 gap-2">
            {scheduling.stale ? (
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => toggle(true)} data-testid="scheduler-restart">
                {busy ? "Working…" : "Turn on again"}
              </button>
            ) : null}
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => toggle(false)} data-testid="scheduler-off">
              {busy && !scheduling.stale ? "Turning off…" : "Turn off"}
            </button>
          </div>
        ) : (
          <button type="button" className="btn-primary shrink-0" disabled={busy} onClick={() => toggle(true)} data-testid="scheduler-on">
            <ClockIcon size={16} />
            {busy ? "Turning on…" : "Turn on on-time publishing"}
          </button>
        )
      ) : null}
    </section>
  );
}
