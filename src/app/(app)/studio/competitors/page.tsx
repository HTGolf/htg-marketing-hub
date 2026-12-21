import { requireUser } from "@/lib/supabase/server";
import { todayIso } from "@/lib/format";
import { observation } from "@/lib/studio/research";
import { Research } from "@/components/studio/research";

export const metadata = { title: "Competitor research" };

export default async function Competitors() {
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("studio_research")
    .select("id,data")
    .order("created_at", { ascending: false })
    .limit(500);
  const entries = (data ?? []).flatMap((row) => {
    const parsed = observation.safeParse(row.data);
    return parsed.success ? [{ id: String(row.id), data: parsed.data }] : [];
  });
  return (
    <Research
      entries={entries}
      today={todayIso()}
      connected={!!process.env.YOUTUBE_API_KEY}
      issue={
        error
          ? ["42P01", "PGRST205"].includes(error.code)
            ? "Run supabase/migrations/0015_studio.sql in Supabase to save team research."
            : "Team research could not load. Check Supabase access."
          : null
      }
    />
  );
}
