"use client";

import { useId, useState, useTransition } from "react";
import type { BrandCheck, Concept, Location, Shot } from "@/lib/ai/schemas";
import { formatMinutes } from "@/lib/format";
import { shotTotals } from "@/lib/shots";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon } from "@/components/ui/icons";

export type SaveFn<T> = (value: T) => Promise<{ error?: string }>;
interface EditorProps<T> {
  initial: T;
  onSave: SaveFn<T>;
  onCancel: () => void;
}

function useEditor<T>(initial: T, save: SaveFn<T>) {
  const [value, setValueState] = useState<T>(initial);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const setValue = (v: T) => {
    setValueState(v);
    setDirty(true);
  };
  const onSave = () =>
    start(async () => {
      const res = await save(value);
      setError(res.error ?? null);
      if (!res.error) setDirty(false);
    });
  return { value, setValue, dirty, error, pending, onSave };
}

function EditorFooter({
  dirty,
  pending,
  error,
  onSave,
  onCancel,
  extra,
}: {
  dirty: boolean;
  pending: boolean;
  error: string | null;
  onSave: () => void;
  onCancel: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 mt-6 -mx-1 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-paper/95 px-3 py-3 shadow-[0_-8px_24px_-16px_rgb(0_0_0/0.25)] backdrop-blur lg:bottom-4">
      <button type="button" className="btn-primary" disabled={pending} onClick={onSave}>
        {pending ? "Saving…" : "Save changes"}
      </button>
      <button type="button" className="btn-quiet" disabled={pending} onClick={onCancel}>
        Cancel
      </button>
      <span className="text-[0.8125rem] text-muted">{dirty ? "Unsaved changes" : "No changes yet"}</span>
      {extra ? <span className="ml-auto text-[0.8125rem] font-medium text-ink-2">{extra}</span> : null}
      {error ? (
        <p role="alert" className="basis-full text-sm text-brand-strong">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  rows = 3,
  multiline = true,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  multiline?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {multiline ? (
        <textarea id={id} className="field" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Concept
export const EMPTY_CONCEPT: Concept = {
  hook: "",
  story: "",
  key_message: "",
  proof: "",
  call_to_action: "",
  tone_notes: "",
};

const CONCEPT_FIELDS: { key: keyof Concept; label: string; rows: number }[] = [
  { key: "hook", label: "Hook", rows: 2 },
  { key: "story", label: "Story", rows: 7 },
  { key: "key_message", label: "Key message", rows: 2 },
  { key: "proof", label: "Proof", rows: 3 },
  { key: "call_to_action", label: "Call to action", rows: 1 },
  { key: "tone_notes", label: "Tone notes", rows: 3 },
];

export function ConceptEditor({ initial, onSave, onCancel }: EditorProps<Concept>) {
  const ed = useEditor(initial, onSave);
  const uid = useId();
  return (
    <div>
      <div className="grid max-w-4xl gap-5">
        {CONCEPT_FIELDS.map((f) => (
          <Field
            key={f.key}
            id={`${uid}-${f.key}`}
            label={f.label}
            rows={f.rows}
            value={ed.value[f.key]}
            onChange={(v) => ed.setValue({ ...ed.value, [f.key]: v })}
          />
        ))}
      </div>
      <EditorFooter {...ed} onCancel={onCancel} />
    </div>
  );
}

// ------------------------------------------------------------------ Locations
const EMPTY_LOCATION: Location = { name: "", why_it_fits: "", what_to_shoot: "", check_before_booking: "" };

export function LocationsEditor({ initial, onSave, onCancel }: EditorProps<Location[]>) {
  const ed = useEditor(initial, onSave);
  const uid = useId();
  const update = (i: number, patch: Partial<Location>) =>
    ed.setValue(ed.value.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  return (
    <div>
      <ol className="grid gap-4 xl:grid-cols-3">
        {ed.value.map((loc, i) => (
          <li key={i} className="card space-y-4 p-4 sm:p-5" data-location-editor>
            <div className="flex items-center justify-between">
              <p className="eyebrow">Option {i + 1}</p>
              <button
                type="button"
                className="btn-quiet btn-sm -mr-2 text-muted hover:text-brand-strong"
                onClick={() => ed.setValue(ed.value.filter((_, idx) => idx !== i))}
                aria-label={`Remove option ${i + 1}`}
              >
                <TrashIcon size={16} />
                Remove
              </button>
            </div>
            <Field id={`${uid}-${i}-name`} label="Name" multiline={false} value={loc.name} onChange={(v) => update(i, { name: v })} />
            <Field id={`${uid}-${i}-why`} label="Why it fits" value={loc.why_it_fits} onChange={(v) => update(i, { why_it_fits: v })} />
            <Field id={`${uid}-${i}-what`} label="What to shoot" value={loc.what_to_shoot} onChange={(v) => update(i, { what_to_shoot: v })} />
            <div>
              <Field
                id={`${uid}-${i}-check`}
                label="Check before booking"
                value={loc.check_before_booking}
                onChange={(v) => update(i, { check_before_booking: v })}
              />
              <p className="hint">One item per line becomes a checklist.</p>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="btn-ghost mt-4" onClick={() => ed.setValue([...ed.value, { ...EMPTY_LOCATION }])}>
        <PlusIcon size={16} />
        Add location
      </button>
      <EditorFooter {...ed} onCancel={onCancel} />
    </div>
  );
}

// ------------------------------------------------------------------ Shot list
const EMPTY_SHOT: Shot = {
  number: 1,
  scene: "",
  framing: "",
  action: "",
  talent: "",
  product: "",
  props: "",
  est_minutes: 5,
  priority: "must",
};

const renumber = (shots: Shot[]): Shot[] => shots.map((s, i) => ({ ...s, number: i + 1 }));

export function ShotListEditor({ initial, onSave, onCancel }: EditorProps<Shot[]>) {
  const ed = useEditor(initial, (v) => onSave(renumber(v)));
  const uid = useId();
  const set = (shots: Shot[]) => ed.setValue(renumber(shots));
  const update = (i: number, patch: Partial<Shot>) => set(ed.value.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= ed.value.length) return;
    const next = [...ed.value];
    [next[i], next[j]] = [next[j], next[i]];
    set(next);
  };
  const t = shotTotals(ed.value);

  const text = (i: number, key: "scene" | "framing" | "action" | "talent" | "product" | "props", label: string, rows = 1) => (
    <Field
      id={`${uid}-${i}-${key}`}
      label={label}
      rows={rows}
      multiline={rows > 1}
      value={ed.value[i][key]}
      onChange={(v) => update(i, { [key]: v })}
    />
  );

  return (
    <div>
      <p className="hint mb-4 mt-0">
        Name scenes by place first, then any detail after a comma (&ldquo;Practice green, golden hour&rdquo;). Shots at the
        same place are grouped together.
      </p>
      <ol className="space-y-3">
        {ed.value.map((shot, i) => (
          <li key={i} className="card p-4 sm:p-5" data-shot-editor>
            <div className="mb-4 flex items-center justify-between gap-3">
              <p className="font-serif text-lg leading-none">
                <span className="sr-only">Shot </span>
                {String(shot.number).padStart(2, "0")}
              </p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="btn-quiet btn-sm px-2"
                  aria-label={`Move shot ${shot.number} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUpIcon size={16} />
                </button>
                <button
                  type="button"
                  className="btn-quiet btn-sm px-2"
                  aria-label={`Move shot ${shot.number} down`}
                  disabled={i === ed.value.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDownIcon size={16} />
                </button>
                <button
                  type="button"
                  className="btn-quiet btn-sm px-2 text-muted hover:text-brand-strong"
                  aria-label={`Remove shot ${shot.number}`}
                  onClick={() => set(ed.value.filter((_, idx) => idx !== i))}
                >
                  <TrashIcon size={16} />
                </button>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">{text(i, "scene", "Scene")}</div>
              <div className="sm:col-span-2">{text(i, "framing", "Framing")}</div>
              <div className="sm:col-span-2 lg:col-span-4">{text(i, "action", "Action", 2)}</div>
              {text(i, "talent", "Talent")}
              {text(i, "product", "Product")}
              {text(i, "props", "Props")}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${uid}-${i}-min`} className="label">
                    Minutes
                  </label>
                  <input
                    id={`${uid}-${i}-min`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    className="field tabular-nums"
                    value={shot.est_minutes}
                    onChange={(e) => update(i, { est_minutes: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-${i}-priority`} className="label">
                    Priority
                  </label>
                  <select
                    id={`${uid}-${i}-priority`}
                    className="field"
                    value={shot.priority}
                    onChange={(e) => update(i, { priority: e.target.value as Shot["priority"] })}
                  >
                    <option value="must">Must</option>
                    <option value="nice">Nice</option>
                  </select>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="btn-ghost mt-4" onClick={() => set([...ed.value, { ...EMPTY_SHOT }])}>
        <PlusIcon size={16} />
        Add shot
      </button>
      <EditorFooter
        {...ed}
        onCancel={onCancel}
        extra={
          <span className="tabular-nums">
            Must {formatMinutes(t.must)} · Nice {formatMinutes(t.nice)} · Total {formatMinutes(t.total)}
          </span>
        }
      />
    </div>
  );
}

// ------------------------------------------------------------------ Brand check
export function BrandCheckEditor({ initial, onSave, onCancel }: EditorProps<BrandCheck>) {
  const ed = useEditor(initial, onSave);
  const uid = useId();
  const updateNote = (i: number, patch: Partial<BrandCheck["notes"][number]>) =>
    ed.setValue({
      ...ed.value,
      notes: ed.value.notes.map((n, idx) => (idx === i ? { ...n, ...patch } : n)),
    });
  return (
    <div>
      <fieldset className="mb-5">
        <legend className="label">Verdict</legend>
        <div className="inline-flex rounded-md border border-line-strong p-0.5">
          {(
            [
              ["pass", "Pass"],
              ["flag", "Flag"],
            ] as const
          ).map(([v, label]) => (
            <label
              key={v}
              className={`cursor-pointer rounded-[5px] px-4 py-1.5 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus ${
                ed.value.verdict === v ? "bg-ink text-paper" : "text-ink-2 hover:bg-surface"
              }`}
            >
              <input
                type="radio"
                name={`${uid}-verdict`}
                value={v}
                className="sr-only"
                checked={ed.value.verdict === v}
                onChange={() => ed.setValue({ ...ed.value, verdict: v })}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <ol className="space-y-3">
        {ed.value.notes.map((n, i) => (
          <li key={i} className="card space-y-4 p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <p className="eyebrow">Note {i + 1}</p>
              <button
                type="button"
                className="btn-quiet btn-sm -mr-2 text-muted hover:text-brand-strong"
                onClick={() => ed.setValue({ ...ed.value, notes: ed.value.notes.filter((_, idx) => idx !== i) })}
                aria-label={`Remove note ${i + 1}`}
              >
                <TrashIcon size={16} />
                Remove
              </button>
            </div>
            <Field id={`${uid}-${i}-rule`} label="Rule" multiline={false} value={n.rule} onChange={(v) => updateNote(i, { rule: v })} />
            <Field id={`${uid}-${i}-issue`} label="Issue" rows={2} value={n.issue} onChange={(v) => updateNote(i, { issue: v })} />
            <Field
              id={`${uid}-${i}-suggestion`}
              label="Suggestion"
              rows={2}
              value={n.suggestion}
              onChange={(v) => updateNote(i, { suggestion: v })}
            />
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="btn-ghost mt-4"
        onClick={() => ed.setValue({ ...ed.value, notes: [...ed.value.notes, { rule: "", issue: "", suggestion: "" }] })}
      >
        <PlusIcon size={16} />
        Add note
      </button>
      <EditorFooter {...ed} onCancel={onCancel} />
    </div>
  );
}
