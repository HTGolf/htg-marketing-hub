"use client";

import { useState, useTransition } from "react";
import type { BrandCheck, Concept, Location, Shot } from "@/lib/ai/schemas";

type SaveFn<T> = (value: T) => Promise<{ error?: string }>;

function SaveBar({
  dirty,
  pending,
  error,
  saved,
  onSave,
}: {
  dirty: boolean;
  pending: boolean;
  error: string | null;
  saved: boolean;
  onSave: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary" disabled={!dirty || pending} onClick={onSave}>
        {pending ? "Saving..." : "Save changes"}
      </button>
      {error ? <span className="text-sm text-brand-strong">{error}</span> : null}
      {saved && !dirty && !error ? <span className="text-sm text-ok">Saved</span> : null}
    </div>
  );
}

function useEditor<T>(initial: T, save: SaveFn<T>) {
  const [value, setValueState] = useState<T>(initial);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const setValue = (v: T) => {
    setValueState(v);
    setDirty(true);
    setSaved(false);
  };
  const onSave = () =>
    start(async () => {
      const res = await save(value);
      if (res.error) setError(res.error);
      else {
        setError(null);
        setDirty(false);
        setSaved(true);
      }
    });
  return { value, setValue, dirty, saved, error, pending, onSave };
}

function TextField({
  label,
  value,
  onChange,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <textarea className="field" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// ------------------------------------------------------------------ Concept
const CONCEPT_FIELDS: { key: keyof Concept; label: string; rows: number }[] = [
  { key: "hook", label: "Hook", rows: 2 },
  { key: "story", label: "Story", rows: 6 },
  { key: "key_message", label: "Key message", rows: 2 },
  { key: "proof", label: "Proof", rows: 3 },
  { key: "call_to_action", label: "Call to action", rows: 2 },
  { key: "tone_notes", label: "Tone notes", rows: 3 },
];

export function ConceptEditor({ initial, onSave }: { initial: Concept; onSave: SaveFn<Concept> }) {
  const ed = useEditor(initial, onSave);
  return (
    <div>
      <div className="space-y-3">
        {CONCEPT_FIELDS.map((f) => (
          <TextField
            key={f.key}
            label={f.label}
            rows={f.rows}
            value={ed.value[f.key]}
            onChange={(v) => ed.setValue({ ...ed.value, [f.key]: v })}
          />
        ))}
      </div>
      <SaveBar {...ed} />
    </div>
  );
}

// ------------------------------------------------------------------ Locations
const EMPTY_LOCATION: Location = { name: "", why_it_fits: "", what_to_shoot: "", check_before_booking: "" };

export function LocationsEditor({
  initial,
  onSave,
}: {
  initial: Location[];
  onSave: SaveFn<Location[]>;
}) {
  const ed = useEditor(initial, onSave);
  const update = (i: number, patch: Partial<Location>) =>
    ed.setValue(ed.value.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  return (
    <div>
      <div className="space-y-4">
        {ed.value.map((loc, i) => (
          <div key={i} className="rounded-lg border border-line p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-bold">Option {i + 1}</p>
              <button
                type="button"
                className="text-xs font-semibold text-muted hover:text-brand"
                onClick={() => ed.setValue(ed.value.filter((_, idx) => idx !== i))}
              >
                Remove
              </button>
            </div>
            <div className="space-y-3">
              <label className="block">
                <span className="label">Name</span>
                <input className="field" value={loc.name} onChange={(e) => update(i, { name: e.target.value })} />
              </label>
              <TextField label="Why it fits" value={loc.why_it_fits} onChange={(v) => update(i, { why_it_fits: v })} />
              <TextField label="What to shoot" value={loc.what_to_shoot} onChange={(v) => update(i, { what_to_shoot: v })} />
              <TextField
                label="Check before booking"
                value={loc.check_before_booking}
                onChange={(v) => update(i, { check_before_booking: v })}
              />
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="btn-ghost mt-3"
        onClick={() => ed.setValue([...ed.value, { ...EMPTY_LOCATION }])}
      >
        Add location
      </button>
      <SaveBar {...ed} />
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

export function ShotListEditor({ initial, onSave }: { initial: Shot[]; onSave: SaveFn<Shot[]> }) {
  const ed = useEditor(initial, (v) => onSave(renumber(v)));
  const set = (shots: Shot[]) => ed.setValue(renumber(shots));
  const update = (i: number, patch: Partial<Shot>) =>
    set(ed.value.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= ed.value.length) return;
    const next = [...ed.value];
    [next[i], next[j]] = [next[j], next[i]];
    set(next);
  };
  const total = ed.value.reduce((sum, s) => sum + (Number(s.est_minutes) || 0), 0);

  const text = (i: number, key: "scene" | "framing" | "action" | "talent" | "product" | "props") => (
    <textarea
      aria-label={key}
      className="field min-w-32"
      rows={2}
      value={ed.value[i][key]}
      onChange={(e) => update(i, { [key]: e.target.value })}
    />
  );

  return (
    <div>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <table className="w-full min-w-[60rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
              {["#", "Scene", "Framing", "Action", "Talent", "Product", "Props", "Min", "Priority", ""].map((h) => (
                <th key={h} className="px-1 py-2 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ed.value.map((shot, i) => (
              <tr key={i} className="border-b border-line align-top">
                <td className="px-1 py-2 font-bold">{shot.number}</td>
                <td className="px-1 py-2">{text(i, "scene")}</td>
                <td className="px-1 py-2">{text(i, "framing")}</td>
                <td className="px-1 py-2">{text(i, "action")}</td>
                <td className="px-1 py-2">{text(i, "talent")}</td>
                <td className="px-1 py-2">{text(i, "product")}</td>
                <td className="px-1 py-2">{text(i, "props")}</td>
                <td className="px-1 py-2">
                  <input
                    aria-label="Estimated minutes"
                    type="number"
                    min={0}
                    step={1}
                    className="field w-16"
                    value={shot.est_minutes}
                    onChange={(e) => update(i, { est_minutes: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </td>
                <td className="px-1 py-2">
                  <select
                    aria-label="Priority"
                    className="field w-24"
                    value={shot.priority}
                    onChange={(e) => update(i, { priority: e.target.value as Shot["priority"] })}
                  >
                    <option value="must">Must</option>
                    <option value="nice">Nice</option>
                  </select>
                </td>
                <td className="whitespace-nowrap px-1 py-2">
                  <button type="button" aria-label="Move up" className="px-1.5 text-muted hover:text-ink" onClick={() => move(i, -1)}>
                    Up
                  </button>
                  <button type="button" aria-label="Move down" className="px-1.5 text-muted hover:text-ink" onClick={() => move(i, 1)}>
                    Down
                  </button>
                  <button
                    type="button"
                    aria-label="Remove shot"
                    className="px-1.5 text-muted hover:text-brand"
                    onClick={() => set(ed.value.filter((_, idx) => idx !== i))}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="btn-ghost" onClick={() => set([...ed.value, { ...EMPTY_SHOT }])}>
          Add shot
        </button>
        <p className="text-sm font-semibold">
          Total estimated time: {Math.floor(total / 60)} h {Math.round(total % 60)} min
        </p>
      </div>
      <SaveBar {...ed} />
    </div>
  );
}

// ------------------------------------------------------------------ Brand check
export function BrandCheckEditor({
  initial,
  onSave,
}: {
  initial: BrandCheck;
  onSave: SaveFn<BrandCheck>;
}) {
  const ed = useEditor(initial, onSave);
  const updateNote = (i: number, patch: Partial<BrandCheck["notes"][number]>) =>
    ed.setValue({
      ...ed.value,
      notes: ed.value.notes.map((n, idx) => (idx === i ? { ...n, ...patch } : n)),
    });
  return (
    <div>
      <div className="mb-3 flex items-center gap-3">
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${
            ed.value.verdict === "pass" ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn"
          }`}
        >
          {ed.value.verdict === "pass" ? "Pass" : "Flagged"}
        </span>
        <select
          aria-label="Verdict"
          className="field w-32"
          value={ed.value.verdict}
          onChange={(e) => ed.setValue({ ...ed.value, verdict: e.target.value as BrandCheck["verdict"] })}
        >
          <option value="pass">Pass</option>
          <option value="flag">Flag</option>
        </select>
      </div>
      <div className="space-y-3">
        {ed.value.notes.map((n, i) => (
          <div key={i} className="rounded-lg border border-line p-3">
            <div className="space-y-2">
              <label className="block">
                <span className="label">Rule</span>
                <input className="field" value={n.rule} onChange={(e) => updateNote(i, { rule: e.target.value })} />
              </label>
              <TextField label="Issue" rows={2} value={n.issue} onChange={(v) => updateNote(i, { issue: v })} />
              <TextField label="Suggestion" rows={2} value={n.suggestion} onChange={(v) => updateNote(i, { suggestion: v })} />
            </div>
            <button
              type="button"
              className="mt-2 text-xs font-semibold text-muted hover:text-brand"
              onClick={() => ed.setValue({ ...ed.value, notes: ed.value.notes.filter((_, idx) => idx !== i) })}
            >
              Remove note
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="btn-ghost mt-3"
        onClick={() =>
          ed.setValue({ ...ed.value, notes: [...ed.value.notes, { rule: "", issue: "", suggestion: "" }] })
        }
      >
        Add note
      </button>
      <SaveBar {...ed} />
    </div>
  );
}
