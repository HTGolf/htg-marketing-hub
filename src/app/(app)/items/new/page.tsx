import Link from "next/link";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { CATEGORIES, PRODUCT_LINES } from "@/lib/constants";
import { createItem } from "../actions";

export const metadata = { title: "New item" };

function Fieldset({ legend, hint, children }: { legend: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="card grid gap-5 p-5 sm:p-7 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-10">
      <div>
        <legend className="text-[1.0625rem] font-semibold tracking-[-0.02em]">{legend}</legend>
        {hint ? <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted">{hint}</p> : null}
      </div>
      <div className="space-y-5">{children}</div>
    </fieldset>
  );
}

export default async function NewItemPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  // Title problems are shown on the field itself; anything else goes in the banner.
  const titleError = error && /title/i.test(error) ? error : null;
  const formError = error && !titleError ? error : null;
  const optional = <span className="label-note">(optional)</span>;
  return (
    <div className="max-w-4xl">
      <Link href="/items" className="mb-5 inline-flex min-h-8 items-center gap-1.5 rounded-sm text-[0.84375rem] text-muted transition-colors hover:text-fg">
        <ArrowLeftIcon size={16} />
        Items
      </Link>
      <PageHeader
        title="New item"
        description="Start with the idea. Once it is saved, Generate asks the Creative Director for a concept, three locations and a shot list."
      />

      <form action={createItem} className="space-y-3">
        {formError ? (
          <Banner tone="error" role="alert">
            {formError}
          </Banner>
        ) : null}

        <Fieldset legend="The basics" hint="The title is how the team finds it later.">
          <div>
            <label htmlFor="title" className="label">
              Title
            </label>
            <input
              id="title"
              name="title"
              required
              autoFocus={Boolean(titleError)}
              className="field"
              placeholder="Junior Sets Commercial"
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? "title-err" : undefined}
            />
            {titleError ? (
              <p id="title-err" role="alert" className="field-error">
                {titleError}
              </p>
            ) : null}
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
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
        </Fieldset>

        <Fieldset legend="The idea" hint="A few sentences is plenty. Say who it is for and what it should prove.">
          <div>
            <label htmlFor="idea" className="label">
              Idea {optional}
            </label>
            <textarea
              id="idea"
              name="idea"
              rows={6}
              className="field"
              placeholder="Show the path from beginner to competitor, with fitting by height, strength and skill."
            />
          </div>
        </Fieldset>

        <Fieldset legend="The shoot" hint="A booked location becomes option one in the location plan.">
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="shoot_date" className="label">
                Shoot date {optional}
              </label>
              <input id="shoot_date" name="shoot_date" type="date" className="field" />
            </div>
            <div>
              <label htmlFor="shoot_location" className="label">
                Shoot location {optional}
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
              Deliverables {optional}
            </label>
            <input
              id="deliverables"
              name="deliverables"
              className="field"
              placeholder="30s hero, 15s cutdown, vertical social"
            />
          </div>
        </Fieldset>

        <div className="flex flex-wrap items-center gap-3 pt-4 md:pl-[16.25rem]">
          <SubmitButton className="btn-primary" pendingText="Creating…">
            Create item
          </SubmitButton>
          <Link href="/items" className="btn-quiet">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
