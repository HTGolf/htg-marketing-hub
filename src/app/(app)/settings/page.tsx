import { getSpendStatus } from "@/lib/ai/run";
import { createClient } from "@/lib/supabase/server";
import { saveCap } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { saved, error } = await searchParams;
  const supabase = await createClient();
  const spend = await getSpendStatus(supabase).catch(() => null);
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold">Settings</h1>
      <form action={saveCap} className="card space-y-3">
        <div>
          <label htmlFor="cap" className="label">
            Monthly AI spend cap (USD)
          </label>
          <input
            id="cap"
            name="cap"
            type="number"
            min={0}
            step="1"
            required
            defaultValue={spend?.capUsd ?? 200}
            className="field"
          />
          <p className="mt-1 text-xs text-muted">
            AI generation pauses once this month&apos;s spend reaches the cap.
            {spend ? ` Spent so far this month: $${spend.spentUsd.toFixed(2)}.` : ""}
          </p>
        </div>
        {error ? <p className="text-sm text-brand-strong">{error}</p> : null}
        {saved ? <p className="text-sm text-ok">Saved.</p> : null}
        <button className="btn-primary">Save cap</button>
      </form>
    </div>
  );
}
