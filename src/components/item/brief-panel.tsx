"use client";

import { useId, useState } from "react";
import { updateBrief } from "@/app/(app)/items/actions";
import { ChevronDownIcon, PencilIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { BRIEF_KEYS, BRIEF_LABELS, mergeBrief, type Brief, type BriefKey } from "@/lib/brief";
import type { Category, ProductLine } from "@/lib/constants";
import { BriefFields, BriefStrengthMeter, emptyBriefValues } from "./brief-fields";

const HEADLINE: BriefKey[] = ["goal", "audience", "key_message"];

/** The brief, compact, in the item header: strength, the three headline fields, the rest on demand. */
export function BriefPanel({
  itemId,
  category,
  productLine,
  brief,
  onSaved,
}: {
  itemId: string;
  category: Category;
  productLine: ProductLine;
  brief: Brief | null | undefined;
  onSaved: (brief: Brief | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const uid = useId();
  const filled = BRIEF_KEYS.filter((k) => brief?.[k]?.trim());
  const headline = HEADLINE.filter((k) => brief?.[k]?.trim());
  const rest = filled.filter((k) => !HEADLINE.includes(k));
  const clar = (brief?.clarifications ?? []).filter((c) => c.answer.trim());
  const hasMore = rest.length > 0 || clar.length > 0;

  if (editing) {
    return (
      <BriefEditor
        itemId={itemId}
        category={category}
        productLine={productLine}
        brief={brief}
        onCancel={() => setEditing(false)}
        onSaved={(b) => {
          onSaved(b);
          setEditing(false);
        }}
      />
    );
  }

  return (
    <section aria-labelledby={`${uid}-h`} className="card mt-3 px-4 py-4 sm:px-5" data-testid="brief-panel">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 id={`${uid}-h`} className="text-[0.71875rem] font-semibold tracking-[0.12em] text-muted uppercase">
            Brief
          </h2>
          <BriefStrengthMeter brief={brief} compact />
        </div>
        <button type="button" className="btn-quiet btn-sm -mr-2" onClick={() => setEditing(true)}>
          <PencilIcon size={15} />
          {filled.length ? "Edit brief" : "Add a brief"}
        </button>
      </div>
      {headline.length ? (
        <dl className="mt-3 grid gap-x-6 gap-y-2.5 md:grid-cols-3">
          {headline.map((k) => (
            <div key={k} className="min-w-0">
              <dt className="text-[0.75rem] text-muted">{BRIEF_LABELS[k]}</dt>
              <dd className={`mt-0.5 text-[0.875rem] leading-snug text-fg ${open ? "" : "line-clamp-2"}`}>{brief![k]}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-[0.8125rem] leading-relaxed text-muted">
          {filled.length
            ? "No goal, audience or key message yet."
            : "No brief yet. A goal, an audience and a key message give the Creative Director much more to work with."}
        </p>
      )}
      {hasMore ? (
        <>
          {open ? (
            <div id={`${uid}-more`} className="mt-3 border-t border-line pt-3">
              {rest.length ? (
                <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2 md:grid-cols-3">
                  {rest.map((k) => (
                    <div key={k} className="min-w-0">
                      <dt className="text-[0.75rem] text-muted">{BRIEF_LABELS[k]}</dt>
                      <dd className="mt-0.5 text-[0.875rem] leading-snug text-fg">{brief![k]}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {clar.length ? (
                <div className={rest.length ? "mt-4" : undefined}>
                  <p className="text-[0.75rem] text-muted">Answers to the planner&apos;s questions</p>
                  <dl className="mt-1.5 space-y-2" data-testid="brief-clarifications">
                    {clar.map((c) => (
                      <div key={c.question} className="text-[0.875rem] leading-snug">
                        <dt className="text-fg-2">{c.question}</dt>
                        <dd className="text-fg">{c.answer}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}
            </div>
          ) : null}
          <button
            type="button"
            className="btn-link mt-3 text-[0.8125rem] no-underline"
            aria-expanded={open}
            aria-controls={`${uid}-more`}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Show less" : `Show full brief${clar.length ? ` and ${clar.length} ${clar.length === 1 ? "answer" : "answers"}` : ""}`}
            <ChevronDownIcon size={14} className={open ? "rotate-180" : undefined} />
          </button>
        </>
      ) : null}
    </section>
  );
}

function BriefEditor({
  itemId,
  category,
  productLine,
  brief,
  onCancel,
  onSaved,
}: {
  itemId: string;
  category: Category;
  productLine: ProductLine;
  brief: Brief | null | undefined;
  onCancel: () => void;
  onSaved: (brief: Brief | null) => void;
}) {
  const [values, setValues] = useState(emptyBriefValues(brief));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  return (
    <form
      className="card mt-3 space-y-5 p-4 sm:p-6"
      data-testid="brief-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError(null);
        const res = await updateBrief(itemId, values);
        setPending(false);
        if (res.error) {
          setError(res.error);
          toast.error(`Brief not saved: ${res.error}`);
          return;
        }
        toast.success("Brief saved");
        onSaved(mergeBrief(brief, values));
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-lg font-semibold tracking-[-0.02em]">Brief</p>
          <p className="text-[0.8125rem] text-muted">All optional. More detail gives better plans.</p>
        </div>
        <BriefStrengthMeter brief={values} />
      </div>
      <BriefFields
        category={category}
        productLine={productLine}
        values={values}
        onChange={(k, v) => setValues((cur) => ({ ...cur, [k]: v }))}
      />
      {error ? (
        <p role="alert" className="text-sm font-medium text-bad">
          {error}
        </p>
      ) : null}
      <div className="flex gap-3">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save brief"}
        </button>
        <button type="button" className="btn-quiet" onClick={onCancel} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}
