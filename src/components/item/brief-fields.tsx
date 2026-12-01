"use client";

import { useId } from "react";
import { BRIEF_KEYS, briefFields, briefStrength, type Brief, type BriefKey, type BriefLevel } from "@/lib/brief";
import type { Category, ProductLine } from "@/lib/constants";

const LEVEL_STEPS: Record<BriefLevel, number> = { Minimal: 1, Good: 2, "In depth": 3 };

/** A calm three-step meter: Minimal, Good, In depth. Never blocks anything. */
export function BriefStrengthMeter({ brief, compact = false }: { brief: Brief | null | undefined; compact?: boolean }) {
  const s = briefStrength(brief);
  const steps = LEVEL_STEPS[s.level];
  return (
    <div className="flex items-center gap-2.5" data-testid="brief-strength" data-level={s.level}>
      <span className="flex gap-1" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            className={`h-1.5 rounded-full transition-colors duration-300 ${compact ? "w-4" : "w-6"} ${
              i <= steps ? (s.level === "In depth" ? "bg-good" : "bg-fg-2") : "bg-panel-hi"
            }`}
          />
        ))}
      </span>
      <span className="text-[0.8125rem] text-fg-2">
        <span className="font-semibold text-fg">{s.level}</span>
        {compact ? null : (
          <span className="text-muted">
            {" "}
            · {s.filled} of {s.total} filled
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * The optional brief fields. Controlled: the parent keeps the values (so the meter updates live) and the
 * inputs also carry `brief_<key>` names for plain form posts.
 */
export function BriefFields({
  category,
  productLine,
  values,
  onChange,
}: {
  category: Category;
  productLine?: ProductLine;
  values: Partial<Record<BriefKey, string>>;
  onChange: (key: BriefKey, value: string) => void;
}) {
  const uid = useId();
  const fields = briefFields(category, productLine);
  return (
    <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
      {fields.map((f) => {
        const id = `${uid}-${f.key}`;
        const long = f.key === "goal" || f.key === "notes" || f.key === "must_include";
        return (
          <div key={f.key} className={f.wide ? "sm:col-span-2" : undefined}>
            <label htmlFor={id} className="label">
              {f.label}
            </label>
            {long ? (
              <textarea
                id={id}
                name={`brief_${f.key}`}
                rows={2}
                maxLength={1000}
                className="field"
                placeholder={f.placeholder}
                value={values[f.key] ?? ""}
                onChange={(e) => onChange(f.key, e.target.value)}
              />
            ) : (
              <input
                id={id}
                name={`brief_${f.key}`}
                maxLength={1000}
                className="field"
                placeholder={f.placeholder}
                value={values[f.key] ?? ""}
                onChange={(e) => onChange(f.key, e.target.value)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function emptyBriefValues(brief?: Brief | null): Record<BriefKey, string> {
  return Object.fromEntries(BRIEF_KEYS.map((k) => [k, brief?.[k] ?? ""])) as Record<BriefKey, string>;
}
