import { CalendarBoard } from "@/components/calendar/calendar-board";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { CALENDAR_SETUP_MESSAGE, parseMonthParam, monthKey } from "@/lib/calendar";
import { CHANNEL_FILTERS } from "@/lib/constants";
import { loadEntries } from "@/lib/calendar-data";
import { calendarPosts } from "@/lib/instagram/store";
import { todayIso } from "@/lib/format";
import { SuggestionsPanel } from "@/components/suggestions/suggestions-panel";
import { AI_NOT_CONNECTED_MESSAGE, isAiConfigured } from "@/lib/ai/run";
import { getSuggestionState } from "@/lib/suggestions";
import { CALENDAR_SCOPE_KEY, calendarInput } from "@/lib/suggestions/scopes/calendar";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar" };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; channel?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const today = todayIso();
  const ym = parseMonthParam(params.month, today);
  const channel = CHANNEL_FILTERS.find((c) => c === params.channel) ?? null;

  const [result, { data: items, error: itemsError }, { data: auth }, posts] = await Promise.all([
    loadEntries(supabase),
    supabase.from("marketing_items").select("id,title,shoot_date").order("title", { ascending: true }),
    supabase.auth.getUser(),
    // Scheduled and published Instagram posts (none when migration 0008 hasn't run).
    calendarPosts(supabase),
  ]);

  if (!result.ok && result.missing) {
    return (
      <div>
        <PageHeader title="Calendar" description="Campaigns, ads and promotions by channel." />
        <div data-testid="calendar-missing">
          <Banner tone="info" role="status">
            {CALENDAR_SETUP_MESSAGE}
          </Banner>
        </div>
      </div>
    );
  }

  const itemRows = (items ?? []) as { id: string; title: string; shoot_date: string | null }[];
  // Saved suggestions only (reads the table and compares hashes; never calls a model).
  const suggestions = result.ok
    ? await getSuggestionState(supabase, "calendar", CALENDAR_SCOPE_KEY, {
        userId: auth.user?.id ?? null,
        input: calendarInput(result.entries, itemRows.filter((i) => i.shoot_date && i.shoot_date >= today), today),
      })
    : null;

  return (
    <>
      {!result.ok || itemsError ? (
        <div className="mb-6">
          <Banner tone="error" role="alert">
            Could not load everything: {!result.ok ? result.message : itemsError?.message}
          </Banner>
        </div>
      ) : null}
      <CalendarBoard
        month={monthKey(ym)}
        channel={channel}
        today={today}
        entries={result.ok ? result.entries : []}
        items={itemRows}
        posts={posts}
      />
      {suggestions ? (
        <SuggestionsPanel
          scope="calendar"
          scopeKey={CALENDAR_SCOPE_KEY}
          initial={suggestions}
          aiConfigured={isAiConfigured()}
          aiNotConnectedMessage={AI_NOT_CONNECTED_MESSAGE}
          intro="Ideas for the next eight weeks: gaps, quiet channels and what to confirm, from the calendar only."
          busyText="Reading the calendar and writing suggestions…"
          className="mt-8"
        />
      ) : null}
    </>
  );
}
