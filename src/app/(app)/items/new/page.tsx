import { CATEGORIES, PRODUCT_LINES } from "@/lib/constants";
import { createItem } from "../actions";

export default async function NewItemPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold">New item</h1>
      <form action={createItem} className="card space-y-4">
        {error ? (
          <p role="alert" className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-strong">
            {error}
          </p>
        ) : null}
        <div>
          <label htmlFor="title" className="label">
            Title
          </label>
          <input id="title" name="title" required className="field" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="category" className="label">
              Category
            </label>
            <select id="category" name="category" className="field" defaultValue="Commercial">
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="product_line" className="label">
              Product line
            </label>
            <select id="product_line" name="product_line" className="field" defaultValue="Wedges">
              {PRODUCT_LINES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="idea" className="label">
            Idea
          </label>
          <textarea id="idea" name="idea" rows={5} className="field" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="shoot_date" className="label">
              Shoot date (optional)
            </label>
            <input id="shoot_date" name="shoot_date" type="date" className="field" />
          </div>
          <div>
            <label htmlFor="shoot_location" className="label">
              Shoot location (optional)
            </label>
            <input
              id="shoot_location"
              name="shoot_location"
              className="field"
              placeholder="A venue the team already booked"
            />
          </div>
        </div>
        <div>
          <label htmlFor="deliverables" className="label">
            Deliverables (optional)
          </label>
          <input
            id="deliverables"
            name="deliverables"
            className="field"
            placeholder="30s hero, 15s cutdown, vertical social"
          />
        </div>
        <button className="btn-primary">Create item</button>
      </form>
    </div>
  );
}
