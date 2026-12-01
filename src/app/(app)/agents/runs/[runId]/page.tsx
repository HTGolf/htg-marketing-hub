import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { RunLive } from "@/components/agents/run-live";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { isAiConfigured } from "@/lib/ai/run";
import { loadRunView } from "@/lib/agents/api";
import { AGENTS_SETUP_MESSAGE, AgentsMissingError } from "@/lib/agents/store";
import { formatTimestamp } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agent run" };

/**
 * One run. A finished run is read from the database only. An unfinished one is continued by the browser, one
 * step per request, while this page is open.
 */
export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  if (!z.guid().safeParse(runId).success) notFound();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  let view;
  try {
    view = await loadRunView(supabase, runId, auth.user?.id ?? null);
  } catch (e) {
    if (!(e instanceof AgentsMissingError)) throw e;
    return (
      <div>
        <PageHeader title="Agent run" />
        <Banner tone="info" role="status">
          {AGENTS_SETUP_MESSAGE}
        </Banner>
      </div>
    );
  }
  if (!view) notFound();

  return (
    <div>
      <Link href="/agents" className="link-arrow mb-4">
        <ArrowLeftIcon size={15} />
        Agents
      </Link>
      <PageHeader
        eyebrow={
          <Link href={`/agents/${view.agentId}`} className="hover:text-fg">
            {view.agentName} agent
          </Link>
        }
        title={view.trigger === "schedule" ? "Scheduled run" : "Run"}
        description={`${view.trigger === "schedule" ? "Started by the schedule" : `Started by ${view.by ?? "a teammate"}`} · ${formatTimestamp(view.createdAt)}`}
      />
      <RunLive initial={view} aiConfigured={isAiConfigured()} />
    </div>
  );
}
