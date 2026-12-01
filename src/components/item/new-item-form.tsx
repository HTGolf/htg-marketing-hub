"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import type { BriefKey } from "@/lib/brief";
import { CATEGORIES, PRODUCT_LINES, type Category, type ProductLine } from "@/lib/constants";
import { BriefFields, BriefStrengthMeter, emptyBriefValues } from "./brief-fields";

function Fieldset({
  legend,
  hint,
  aside,
  children,
}: {
  legend: string;
  hint?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="card grid gap-5 p-5 sm:p-7 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-10">
      <div>
        <legend className="text-[1.0625rem] font-semibold tracking-[-0.02em]">{legend}</legend>
        {hint ? <div className="mt-1 text-[0.8125rem] leading-relaxed text-muted">{hint}</div> : null}
        {aside ? <div className="mt-4">{aside}</div> : null}
      </div>
      <div className="min-w-0 space-y-5">{children}</div>
    </fieldset>
  );
}

export function NewItemForm({
  action,
  titleError,
  formError,
}: {
  action: (formData: FormData) => void | Promise<void>;
  titleError: string | null;
  formError: string | null;
}) {
  const [category, setCategory] = useState<Category>("Commercial");
  const [productLine, setProductLine] = useState<ProductLine>("Wedges");
  const [brief, setBrief] = useState(emptyBriefValues());
  const optional = <span className="label-note">(optional)</span>;

  return (
    <form action={action} className="space-y-3">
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
            <select
              id="category"
              name="category"
              className="field"
              value={category}
              onChange={(e) => setCategory(e.target.value as Category)}
            >
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="product_line" className="label">
              Product line
            </label>
            <select
              id="product_line"
              name="product_line"
              className="field"
              value={productLine}
              onChange={(e) => setProductLine(e.target.value as ProductLine)}
            >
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
            rows={5}
            className="field"
            placeholder="Show the path from beginner to competitor, with fitting by height, strength and skill."
          />
        </div>
      </Fieldset>

      <Fieldset
        legend="The brief"
        hint={
          <>
            <p>Optional. Skip it and the planner works from the idea.</p>
            <p className="mt-1.5">More detail here gives better plans, and fewer questions before generating.</p>
          </>
        }
        aside={<BriefStrengthMeter brief={brief} />}
      >
        <BriefFields
          category={category}
          productLine={productLine}
          values={brief}
          onChange={(key: BriefKey, value: string) => setBrief((b) => ({ ...b, [key]: value }))}
        />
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
            <input id="shoot_location" name="shoot_location" className="field" placeholder="A venue the team already booked" />
          </div>
        </div>
        <div>
          <label htmlFor="deliverables" className="label">
            Deliverables {optional}
          </label>
          <input id="deliverables" name="deliverables" className="field" placeholder="30s hero, 15s cutdown, vertical social" />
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
  );
}
