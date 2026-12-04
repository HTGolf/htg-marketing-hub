"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RefreshIcon } from "@/components/ui/icons";
import { Banner } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import type { AuditProgress } from "@/lib/seo/store";
import { stopCodeOf } from "@/lib/seo/storefront-messages";

const PHASE_LABEL: Record<string, string> = {
  site: "Checking robots.txt, sitemap and https",
  pages: "Checking pages",
  links: "Checking links",
  finalize: "Scoring",
};

async function errorText(res: Response | null, fallback: string) {
  if (!res) return "Couldn't reach the server. Check the connection and try again.";
  const body = await res.json().catch(() => ({}));
  return typeof body?.error === "string" ? body.error : fallback;
}

/**
 * "Run audit" and the progress while it runs. Nothing runs on page load: the audit starts (or continues) only
 * when someone presses the button, and the browser then drives it step by step until it is done.
 */
export function AuditRunner({
  initial,
  hasResults,
  startUrl = "/api/seo/audits",
  stepBase = "/api/seo/audits",
  labels = { run: "Run audit", again: "Run audit again", busy: "Auditing…", resume: "Continue audit" },
  testId = "run-audit",
  doneMessage = "Audit finished.",
  autoStart = false,
}: {
  initial: AuditProgress | null;
  hasResults: boolean;
  /** Competitor grading reuses this runner with its own routes and words. */
  startUrl?: string;
  stepBase?: string;
  labels?: { run: string; again: string; busy: string; resume: string };
  testId?: string;
  doneMessage?: string;
  /** Start straight away (right after a competitor was added). */
  autoStart?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [progress, setProgress] = useState<AuditProgress | null>(initial);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stopped = useRef(false);

  useEffect(() => {
    stopped.current = false;
    return () => {
      stopped.current = true;
    };
  }, []);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void run();
    // Runs once, on the first render only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  async function drive(start: AuditProgress) {
    let current = start;
    setProgress(current);
    let failures = 0;
    while (!stopped.current && current.status === "running") {
      const res = await fetch(`${stepBase}/${current.id}/step`, { method: "POST" }).catch(() => null);
      if (!res || !res.ok) {
        failures += 1;
        if (failures >= 3 || (res && res.status < 500)) {
          setError(await errorText(res, "The audit couldn't continue. Press the button to pick up where it stopped."));
          return;
        }
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      failures = 0;
      const body = (await res.json()) as { audit: AuditProgress & { busy?: boolean } };
      current = body.audit;
      setProgress(current);
      // Another tab is running this step: wait a moment and ask again.
      if (body.audit.busy) await new Promise((r) => setTimeout(r, 2000));
    }
    if (current.status === "done") {
      toast.success(`${doneMessage} Score ${current.score ?? "-"} of 100.`);
      router.refresh();
    } else if (current.status === "failed") {
      // A storefront password stop has its own panel on the page (shown after the refresh).
      if (!stopCodeOf(current.error)) setError(current.error ?? "The audit stopped. Please run it again.");
      router.refresh();
    }
  }

  async function run() {
    setError(null);
    setRunning(true);
    try {
      if (progress?.status === "running") {
        await drive(progress);
        return;
      }
      const res = await fetch(startUrl, { method: "POST" }).catch(() => null);
      if (!res || !res.ok) {
        setError(await errorText(res, "Couldn't start the audit."));
        return;
      }
      const { audit } = (await res.json()) as { audit: AuditProgress };
      await drive(audit);
    } finally {
      setRunning(false);
    }
  }

  const inProgress = progress?.status === "running";
  const pct = inProgress && progress.pagesPlanned ? Math.min(100, Math.round((progress.pagesDone / progress.pagesPlanned) * 100)) : 0;

  return (
    <div className="space-y-3">
      <button type="button" className="btn-primary" onClick={run} disabled={running} data-testid={testId}>
        <RefreshIcon size={16} className={running ? "animate-spin" : ""} />
        {running ? labels.busy : inProgress ? labels.resume : hasResults ? labels.again : labels.run}
      </button>
      {inProgress ? (
        <div className="card w-full max-w-md p-4" role="status" aria-live="polite" data-testid="audit-progress">
          <div className="flex items-center justify-between gap-3 text-[0.8125rem]">
            <span className="font-medium text-fg">{running ? (PHASE_LABEL[progress.phase ?? "site"] ?? "Working") : "Paused"}</span>
            <span className="text-muted tabular-nums">
              {progress.pagesDone} of {progress.pagesPlanned} pages
            </span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-chart-track" aria-hidden>
            <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${Math.max(4, pct)}%` }} />
          </div>
          <p className="mt-2 text-[0.75rem] text-muted">
            {running ? "Keep this page open until it finishes." : "This audit stopped part way. Press Continue to finish it."}
          </p>
        </div>
      ) : null}
      {error ? (
        <Banner tone="error" role="alert">
          {error}
        </Banner>
      ) : null}
    </div>
  );
}
