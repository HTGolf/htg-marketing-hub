import Link from "next/link";
import { getSpendStatus } from "@/lib/ai/run";
import { STATUSES } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);

  const [{ data: items, error }, { data: upcoming }, spend] = await Promise.all([
    supabase.from("marketing_items").select("status"),
    supabase
      .from("marketing_items")
      .select("id,title,category,shoot_date,shoot_location")
      .gte("shoot_date", today)
      .order("shoot_date", { ascending: true })
      .limit(5),
    getSpendStatus(supabase).catch(() => null),
  ]);

  const counts = new Map<string, number>();
  for (const row of items ?? []) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  const pct = spend ? Math.min(100, (spend.spentUsd / Math.max(spend.capUsd, 0.01)) * 100) : 0;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Home</h1>
      {error ? (
        <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-strong">
          Could not load items: {error.message}
        </p>
      ) : null}

      <section aria-labelledby="status-h">
        <h2 id="status-h" className="label">
          Items by status
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STATUSES.map((s) => (
            <Link
              key={s}
              href={`/items?status=${encodeURIComponent(s)}`}
              className="card transition hover:border-brand"
            >
              <p className="text-3xl font-bold">{counts.get(s) ?? 0}</p>
              <p className="text-sm text-muted">{s}</p>
            </Link>
          ))}
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card" aria-labelledby="shoots-h">
          <h2 id="shoots-h" className="label">
            Upcoming shoots
          </h2>
          {upcoming && upcoming.length > 0 ? (
            <ul className="divide-y divide-line">
              {upcoming.map((u) => (
                <li key={u.id} className="py-2">
                  <Link href={`/items/${u.id}`} className="font-semibold hover:text-brand">
                    {u.title}
                  </Link>
                  <p className="text-sm text-muted">
                    {u.shoot_date}
                    {u.shoot_location ? ` - ${u.shoot_location}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No upcoming shoot dates set.</p>
          )}
        </section>

        <section className="card" aria-labelledby="spend-h">
          <h2 id="spend-h" className="label">
            AI spend this month
          </h2>
          {spend ? (
            <>
              <p className="text-3xl font-bold">
                ${spend.spentUsd.toFixed(2)}{" "}
                <span className="text-base font-medium text-muted">of ${spend.capUsd.toFixed(2)}</span>
              </p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface">
                <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
              </div>
              {!spend.allowed ? (
                <p className="mt-2 text-sm text-brand-strong">Cap reached. AI generation is paused.</p>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted">Spend is unavailable right now.</p>
          )}
        </section>
      </div>

      <section className="card border-dashed bg-surface" aria-labelledby="p2-h">
        <h2 id="p2-h" className="label">
          Coming in Phase 2
        </h2>
        <p className="text-sm text-muted">Sales and ads numbers arrive in Phase 2.</p>
      </section>
    </div>
  );
}
