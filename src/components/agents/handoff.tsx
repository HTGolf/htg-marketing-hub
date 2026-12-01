"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { AgentIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { AGENT_LIST, unavailableReason, type AgentId } from "@/lib/agents/registry";

const DEFAULT_TASK: Record<AgentId, (item: string | null) => string> = {
  ideas: (item) => (item ? `Develop "${item}" in depth: angle options, hooks, shot ideas, risks and what is missing from the brief.` : ""),
  ads: () => "Review the last 7 and 30 days of sales and ads and propose changes.",
  content: (item) => (item ? `Draft captions and post copy for "${item}" for each place it will run.` : ""),
  seo: () => "Review the latest site audit and say what to fix first for search.",
};

/**
 * "Give this to an agent": pick an agent, say what to do, and start an in-depth run. Opens the run page, which
 * shows each step as it happens. Nothing calls a model until the run page advances it.
 */
export function HandoffButton({
  itemId = null,
  itemTitle = null,
  question = "",
  className = "btn-ghost btn-sm",
  label = "Give this to an agent",
  disabled = false,
  agentId: preset = "ideas",
}: {
  itemId?: string | null;
  itemTitle?: string | null;
  /** Prefill for the task, e.g. the last question in the assistant chat. */
  question?: string;
  className?: string;
  label?: string;
  disabled?: boolean;
  /** The agent picked when the dialog opens. */
  agentId?: AgentId;
}) {
  const router = useRouter();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [agentId, setAgentId] = useState<AgentId>("ideas");
  const [task, setTask] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggested = (id: AgentId) => question.trim() || DEFAULT_TASK[id](itemTitle);
  const openDialog = () => {
    setAgentId(preset);
    setTask(suggested(preset));
    setTouched(false);
    setError(null);
    setOpen(true);
  };
  const pick = (id: AgentId) => {
    setAgentId(id);
    if (!touched) setTask(suggested(id));
  };

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/agents/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, task, ...(itemId ? { itemId } : {}) }),
      });
      const data = (await res.json().catch(() => ({}))) as { runId?: string; error?: string };
      if (!res.ok || !data.runId) {
        setError(data.error ?? "Couldn't start the run. Please try again.");
        setBusy(false);
        return;
      }
      router.push(`/agents/runs/${data.runId}`);
    } catch {
      setError("Lost the connection. Check your network and try again.");
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={className} onClick={openDialog} disabled={disabled} data-testid="handoff-open">
        <AgentIcon size={16} />
        {label}
      </button>
      <Modal
        open={open}
        onClose={() => !busy && setOpen(false)}
        dismissible={!busy}
        title="Give this to an agent"
        description={
          itemTitle
            ? `An agent works through "${itemTitle}" in several steps and saves a report. Changes it suggests wait for your approval.`
            : "An agent works through it in several steps and saves a report. Changes it suggests wait for your approval."
        }
        testId="handoff-dialog"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" form={formId} className="btn-primary" disabled={busy || task.trim().length < 3} data-testid="handoff-start">
              {busy ? "Starting…" : "Start the run"}
            </button>
          </div>
        }
      >
        <form
          id={formId}
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <fieldset>
            <legend className="label">Agent</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {AGENT_LIST.map((a) => {
                const off = unavailableReason(a);
                const checked = agentId === a.id;
                return (
                  <label
                    key={a.id}
                    className={`card flex cursor-pointer gap-3 p-3.5 transition-colors duration-200 has-[:focus-visible]:border-brand-line ${
                      checked ? "border-brand-line bg-panel-hi" : "hover:border-line-strong"
                    } ${off ? "cursor-not-allowed opacity-60" : ""}`}
                  >
                    <input
                      type="radio"
                      name="agent"
                      value={a.id}
                      checked={checked}
                      disabled={Boolean(off)}
                      onChange={() => pick(a.id)}
                      className="mt-1 accent-[var(--brand)]"
                    />
                    <span className="min-w-0">
                      <span className="block text-[0.9375rem] font-semibold text-fg">{a.name}</span>
                      <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{off ?? a.job}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`${formId}-task`} className="label">
              What should it do?
            </label>
            <textarea
              id={`${formId}-task`}
              className="field min-h-28"
              value={task}
              maxLength={4000}
              onChange={(e) => {
                setTask(e.target.value);
                setTouched(true);
              }}
              placeholder="e.g. Find three stronger angles for the junior sets shoot"
              data-testid="handoff-task"
            />
            <p className="hint">It reads what it needs from the hub. Runs count toward the agent&apos;s monthly budget.</p>
          </div>
          {error ? (
            <p role="alert" className="rounded-lg border border-bad-line bg-bad-wash px-4 py-3 text-sm text-fg" data-testid="handoff-error">
              {error}
            </p>
          ) : null}
        </form>
      </Modal>
    </>
  );
}
