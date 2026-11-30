import { CalendarBoard } from "@/components/calendar/calendar-board";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { CALENDAR_SETUP_MESSAGE, parseMonthParam, monthKey } from "@/lib/calendar";
import { CHANNEL_FILTERS } from "@/lib/constants";
import { loadEntries } from "@/lib/calendar-data";
import { todayIso } from "@/lib/format";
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

  const [result, { data: items, error: itemsError }] = await Promise.all([
    loadEntries(supabase),
    supabase.from("marketing_items").select("id,title,shoot_date").order("title", { ascending: true }),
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
        items={(items ?? []) as { id: string; title: string; shoot_date: string | null }[]}
      />
    </>
  );
}
