import Link from "next/link";
import { CalendarIcon, PlusIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { PlanProgress, StatusDot, StatusPill } from "@/components/ui/status";
import { CATEGORIES, PRODUCT_LINES, STATUSES, type Status } from "@/lib/constants";
import { formatDate, relativeFromToday, todayIso } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Items" };

type Params = { category?: string; status?: string; product_line?: string };
type Key = keyof Params;

interface Row {
  id: string;
  title: string;
  category: string;
  product_line: string;
  status: Status;
  shoot_date: string | null;
  concept: unknown;
  locations: unknown;
  shot_list: unknown;
  brand_check: unknown;
}

function hrefWith(params: Params, key: Key, value: string | undefined) {
  const next = new URLSearchParams();
  for (const k of ["status", "category", "product_line"] as Key[]) {
    const v = k === key ? value : params[k];
    if (v) next.set(k, v);
  }
  const q = next.toString();
  return q ? `/items?${q}` : "/items";
}

function ChipGroup({
  label,
  name,
  options,
  params,
}: {
  label: string;
  name: Key;
  options: readonly string[];
  params: Params;
}) {
  const current = params[name];
  const chip = (text: string, value: string | undefined, active: boolean, dot?: Status) => (
    <li key={text}>
      <Link
        href={hrefWith(params, name, value)}
        aria-current={active ? "true" : undefined}
        className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] transition-colors ${
          active
            ? "border-ink bg-ink font-medium text-paper"
            : "border-line-strong bg-paper text-ink-2 hover:border-ink/50"
        }`}
      >
        {dot ? <StatusDot status={dot} /> : null}
        {text}
      </Link>
    </li>
  );
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
      <p className="eyebrow w-28 shrink-0 sm:pt-2">{label}</p>
      <ul className="chip-rail" aria-label={`Filter by ${label.toLowerCase()}`}>
        {chip("All", undefined, !current)}
        {options.map((o) =>
          chip(o, current === o ? undefined : o, current === o, name === "status" ? (o as Status) : undefined),
        )}
      </ul>
    </div>
  );
}

export default async function ItemsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const today = todayIso();

  let query = supabase
    .from("marketing_items")
    .select("id,title,category,product_line,status,shoot_date,concept,locations,shot_list,brand_check")
    .order("created_at", { ascending: false });
  if (params.category) query = query.eq("category", params.category);
  if (params.status) query = query.eq("status", params.status);
  if (params.product_line) query = query.eq("product_line", params.product_line);
  const { data, error } = await query;
  const items = (data ?? []) as Row[];
  const filtered = Boolean(params.category || params.status || params.product_line);
  const moreActive = Boolean(params.category || params.product_line);

  return (
    <div>
      <PageHeader
        title="Items"
        description="Every campaign, ad and shoot in one place."
        actions={
          <Link href="/items/new" className="btn-primary">
            <PlusIcon size={16} />
            New item
          </Link>
        }
      />

      <div className="mb-8 space-y-4 border-y border-line py-5">
        <ChipGroup label="Status" name="status" options={STATUSES} params={params} />
        <details className="group" open={moreActive}>
          <summary className="inline-flex cursor-pointer list-none items-center gap-2 text-[0.8125rem] font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            <span className="inline-block transition-transform group-open:rotate-90" aria-hidden>
              ›
            </span>
            Category and product line
            {moreActive ? <span className="pill">Active</span> : null}
          </summary>
          <div className="mt-4 space-y-4">
            <ChipGroup label="Category" name="category" options={CATEGORIES} params={params} />
            <ChipGroup label="Product line" name="product_line" options={PRODUCT_LINES} params={params} />
          </div>
        </details>
      </div>

      {error ? (
        <div className="mb-6">
          <Banner tone="error" role="alert">
            Could not load items: {error.message}
          </Banner>
        </div>
      ) : null}

      {items.length > 0 ? (
        <>
          <div className="mb-3 flex items-center justify-between text-[0.8125rem] text-muted">
            <p>
              {items.length} {items.length === 1 ? "item" : "items"}
              {filtered ? " match" : ""}
            </p>
            {filtered ? (
              <Link href="/items" className="btn-link text-[0.8125rem]">
                Clear filters
              </Link>
            ) : null}
          </div>
          <div className="hidden grid-cols-[minmax(0,1fr)_9.5rem_12rem_7rem] gap-6 border-b border-line px-4 pb-2 text-[0.6875rem] font-semibold tracking-[0.12em] text-muted uppercase md:grid">
            <span>Item</span>
            <span>Shoot</span>
            <span>Plan</span>
            <span>Status</span>
          </div>
          <ul id="items-list" className="divide-y divide-line border-b border-line">
            {items.map((i) => {
              const plan = {
                concept: Boolean(i.concept),
                locations: Boolean(i.locations),
                shots: Boolean(i.shot_list),
                check: Boolean(i.brand_check),
                flagged: (i.brand_check as { verdict?: string } | null)?.verdict === "flag",
              };
              const past = Boolean(i.shoot_date && i.shoot_date < today);
              return (
                <li key={i.id}>
                  <Link
                    href={`/items/${i.id}`}
                    className="group grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2.5 px-1 py-4 transition-colors hover:bg-surface md:grid-cols-[minmax(0,1fr)_9.5rem_12rem_7rem] md:items-center md:gap-6 md:px-4"
                  >
                    <span className="min-w-0">
                      <span className="block font-serif text-[1.1875rem] leading-snug font-medium text-ink group-hover:underline group-hover:decoration-line-strong group-hover:decoration-1 group-hover:underline-offset-4">
                        {i.title}
                      </span>
                      <span className="mt-1 block text-[0.8125rem] text-muted">
                        {i.category} · {i.product_line}
                      </span>
                    </span>
                    <span className="col-start-2 row-start-1 self-start md:col-start-4 md:self-center">
                      <StatusPill status={i.status} />
                    </span>
                    <span className="col-span-2 flex items-center gap-2 text-[0.8125rem] tabular-nums md:col-span-1 md:col-start-2 md:row-start-1 md:block">
                      {i.shoot_date ? (
                        <>
                          <CalendarIcon size={14} className="text-muted md:hidden" />
                          <span className={`whitespace-nowrap ${past ? "text-muted" : "font-medium text-ink"}`}>
                            {formatDate(i.shoot_date)}
                          </span>
                          <span className="whitespace-nowrap text-muted md:mt-0.5 md:block">
                            <span className="md:hidden">· </span>
                            {relativeFromToday(today, i.shoot_date)}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted">No shoot date</span>
                      )}
                      <span className="ml-auto md:hidden">
                        <PlanProgress {...plan} compact />
                      </span>
                    </span>
                    <span className="hidden md:col-start-3 md:row-start-1 md:block">
                      <PlanProgress {...plan} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      ) : filtered ? (
        <div className="rounded-lg border border-dashed border-line-strong px-6 py-14 text-center">
          <p className="font-serif text-2xl">Nothing matches these filters</p>
          <p className="mt-2 text-sm text-muted">Try a different status, category or product line.</p>
          <Link href="/items" className="btn-ghost mt-6">
            Clear filters
          </Link>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-line-strong px-6 py-16 text-center">
          <p className="font-serif text-2xl">No items yet</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
            An item is one piece of marketing: a commercial, an ad, an email. Capture the idea and the Creative
            Director drafts the concept, locations and shot list.
          </p>
          <Link href="/items/new" className="btn-primary mt-6">
            <PlusIcon size={16} />
            Create your first item
          </Link>
        </div>
      )}
    </div>
  );
}
