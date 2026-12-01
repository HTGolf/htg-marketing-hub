"use client";

import { useState } from "react";
import { createPress } from "@/app/(app)/seo/actions";
import { PlusIcon } from "@/components/ui/icons";

/** Starts a release from a marketing item or from a few lines about the news. No AI runs here. */
export function NewPressForm({ items }: { items: { id: string; title: string }[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(fd: FormData) {
    setPending(true);
    setError(null);
    // createPress redirects on success, so only an error comes back.
    const r = await createPress(fd);
    setPending(false);
    if (r?.error) setError(r.error);
  }
  return (
    <form action={submit} className="card grid gap-4 p-5 sm:p-6" data-testid="new-press">
      <div>
        <label htmlFor="press-item" className="label">
          From a marketing item (optional)
        </label>
        <select id="press-item" name="item_id" className="field" defaultValue="">
          <option value="">From scratch</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="press-topic" className="label">
          What&apos;s the news?
        </label>
        <textarea
          id="press-topic"
          name="topic"
          rows={3}
          maxLength={2000}
          className="field"
          placeholder="e.g. Harry Taylor Golf launches junior sets fitted by height, available from [DATE]."
        />
        <p className="hint">Facts only: what is new, for whom, when. The draft uses nothing else.</p>
      </div>
      {error ? (
        <p role="alert" className="text-[0.8125rem] text-bad">
          {error}
        </p>
      ) : null}
      <div>
        <button className="btn-primary" disabled={pending}>
          <PlusIcon size={15} />
          {pending ? "Creating…" : "Create draft"}
        </button>
      </div>
    </form>
  );
}
