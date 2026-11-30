import Link from "next/link";
import { CATEGORIES, PRODUCT_LINES, STATUSES } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Params = { category?: string; status?: string; product_line?: string };

function Select({
  name,
  label,
  options,
  value,
}: {
  name: string;
  label: string;
  options: readonly string[];
  value?: string;
}) {
  return (
    <div className="min-w-36 flex-1">
      <label htmlFor={name} className="label">
        {label}
      </label>
      <select id={name} name={name} defaultValue={value ?? ""} className="field">
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}

export default async function ItemsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const supabase = await createClient();

  let query = supabase
    .from("marketing_items")
    .select("id,title,category,product_line,status,shoot_date")
    .order("created_at", { ascending: false });
  if (params.category) query = query.eq("category", params.category);
  if (params.status) query = query.eq("status", params.status);
  if (params.product_line) query = query.eq("product_line", params.product_line);
  const { data: items, error } = await query;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Items</h1>
        <Link href="/items/new" className="btn-primary">
          New item
        </Link>
      </div>

      <form className="card flex flex-wrap items-end gap-3" method="get">
        <Select name="category" label="Category" options={CATEGORIES} value={params.category} />
        <Select name="status" label="Status" options={STATUSES} value={params.status} />
        <Select
          name="product_line"
          label="Product line"
          options={PRODUCT_LINES}
          value={params.product_line}
        />
        <button className="btn-ghost">Filter</button>
        <Link href="/items" className="btn-ghost">
          Clear
        </Link>
      </form>

      {error ? (
        <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-strong">
          Could not load items: {error.message}
        </p>
      ) : null}

      {items && items.length > 0 ? (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.id}>
              <Link
                href={`/items/${i.id}`}
                className="card flex flex-wrap items-center justify-between gap-2 transition hover:border-brand"
              >
                <div>
                  <p className="font-semibold">{i.title}</p>
                  <p className="text-sm text-muted">
                    {i.category} - {i.product_line}
                    {i.shoot_date ? ` - shoot ${i.shoot_date}` : ""}
                  </p>
                </div>
                <span className="rounded-full bg-surface px-3 py-1 text-xs font-semibold">{i.status}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No items match. Create one to get started.</p>
      )}
    </div>
  );
}
