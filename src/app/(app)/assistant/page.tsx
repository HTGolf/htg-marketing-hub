import { z } from "zod";
import { AssistantChat, type ConversationSummary } from "@/components/assistant/chat";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { getSpendStatus, isAiConfigured } from "@/lib/ai/run";
import { ASSISTANT_SETUP_MESSAGE, getConversation, listConversations, loadRows } from "@/lib/assistant/store";
import { toChatItems } from "@/lib/assistant/view";
import type { ChatItem } from "@/lib/assistant/types";
import { isMissingTableError } from "@/lib/calendar";
import { daysBetween, formatShortDate, todayIso } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function whenLabel(updatedAt: string, today: string): string {
  const day = todayIso(new Date(updatedAt));
  const diff = daysBetween(today, day);
  if (diff === 0) return "Today";
  if (diff === -1) return "Yesterday";
  return formatShortDate(day);
}

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string | string[]; q?: string | string[] }>;
}) {
  const params = await searchParams;
  const raw = params.c;
  const requested = Array.isArray(raw) ? raw[0] : raw;
  // Text from the command field in the top bar: prefilled in a new chat, never sent on its own.
  const rawQ = Array.isArray(params.q) ? params.q[0] : params.q;
  const prefill = !requested && rawQ ? rawQ.slice(0, 8000) : null;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id ?? "";
  const today = todayIso();

  const [{ data: list, error }, spend] = await Promise.all([
    listConversations(supabase, userId),
    getSpendStatus(supabase).catch(() => null),
  ]);

  if (error) {
    return (
      <div>
        <PageHeader title="Assistant" />
        <Banner tone="info" role="status">
          {isMissingTableError(error) ? ASSISTANT_SETUP_MESSAGE : `The assistant is unavailable right now: ${error.message}`}
        </Banner>
      </div>
    );
  }

  const conversations: ConversationSummary[] = (list ?? []).map((c) => ({
    id: String(c.id),
    title: String(c.title),
    when: whenLabel(String(c.updated_at), today),
  }));

  let active: { id: string; title: string } | null = null;
  let items: ChatItem[] = [];
  let missing = false;
  if (requested) {
    const conversation = z.guid().safeParse(requested).success ? await getConversation(supabase, requested, userId) : null;
    if (conversation) {
      active = { id: conversation.id, title: conversation.title };
      items = toChatItems(await loadRows(supabase, conversation.id, userId));
    } else {
      missing = true;
    }
  }

  return (
    <AssistantChat
      conversations={conversations}
      active={active}
      initialItems={items}
      notFound={missing}
      aiConfigured={isAiConfigured()}
      capReached={spend ? !spend.allowed : false}
      prefill={prefill}
    />
  );
}
