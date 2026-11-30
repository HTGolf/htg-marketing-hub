"use client";

import { useState, useTransition } from "react";
import { saveSection, updateDetails, updateStatus } from "@/app/(app)/items/actions";
import type { SectionKey } from "@/lib/ai/schemas";
import { STATUSES } from "@/lib/constants";
import type { MarketingItem } from "@/lib/types";
import {
  BrandCheckEditor,
  ConceptEditor,
  LocationsEditor,
  ShotListEditor,
} from "./section-editors";

type Busy = SectionKey | "all" | null;

function SectionCard({
  title,
  children,
  actions,
}: {
  title: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{title}</h2>
      </div>
      {actions}
      {children}
    </section>
  );
}

export function ItemWorkspace({ initialItem }: { initialItem: MarketingItem }) {
  const [item, setItem] = useState(initialItem);
  const [version, setVersion] = useState(0);
  const [deep, setDeep] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [instructions, setInstructions] = useState<Record<string, string>>({});
  const [statusPending, startStatus] = useTransition();

  const [details, setDetails] = useState({
    idea: item.idea,
    shoot_date: item.shoot_date ?? "",
    shoot_location: item.shoot_location ?? "",
    deliverables: item.deliverables ?? "",
  });
  const [detailsMsg, setDetailsMsg] = useState<string | null>(null);

  async function generate(sections: SectionKey[] | undefined, key: Busy) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/items/${item.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sections,
          deep,
          instruction: key && key !== "all" ? instructions[key] || undefined : undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Generation failed.");
        return;
      }
      setItem(body.item);
      setVersion((v) => v + 1);
      if (body.warning) setNotice(body.warning);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  const save = (section: Parameters<typeof saveSection>[1]) => async (value: unknown) => {
    const res = await saveSection(item.id, section, value);
    return res;
  };

  const regen = (key: SectionKey) => (
    <div className="flex flex-col gap-2 sm:flex-row">
      <input
        className="field"
        placeholder={`Optional instruction, e.g. "lean harder on Harry's Tour story"`}
        value={instructions[key] ?? ""}
        onChange={(e) => setInstructions({ ...instructions, [key]: e.target.value })}
      />
      <button
        type="button"
        className="btn-ghost whitespace-nowrap"
        disabled={busy !== null}
        onClick={() => generate([key], key)}
      >
        {busy === key ? "Working..." : item[key] ? "Regenerate" : "Generate"}
      </button>
    </div>
  );

  const empty = <p className="text-sm text-muted">Not generated yet.</p>;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-brand">
          {item.category} - {item.product_line}
        </p>
        <h1 className="text-2xl font-bold">{item.title}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Status"
            className="field w-40"
            value={item.status}
            disabled={statusPending}
            onChange={(e) => {
              const status = e.target.value as MarketingItem["status"];
              setItem({ ...item, status });
              startStatus(async () => {
                const res = await updateStatus(item.id, status);
                if (res.error) setError(res.error);
              });
            }}
          >
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <a href={`/api/items/${item.id}/pdf`} className="btn-ghost">
            Export PDF
          </a>
        </div>
      </div>

      <section className="card space-y-3">
        <h2 className="text-lg font-bold">Idea and shoot details</h2>
        <label className="block">
          <span className="label">Idea</span>
          <textarea
            className="field"
            rows={4}
            value={details.idea}
            onChange={(e) => setDetails({ ...details, idea: e.target.value })}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="label">Shoot date</span>
            <input
              type="date"
              className="field"
              value={details.shoot_date}
              onChange={(e) => setDetails({ ...details, shoot_date: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="label">Shoot location</span>
            <input
              className="field"
              value={details.shoot_location}
              onChange={(e) => setDetails({ ...details, shoot_location: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="label">Deliverables</span>
            <input
              className="field"
              value={details.deliverables}
              onChange={(e) => setDetails({ ...details, deliverables: e.target.value })}
            />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="btn-ghost"
            onClick={async () => {
              const res = await updateDetails(item.id, {
                idea: details.idea,
                shoot_date: details.shoot_date || null,
                shoot_location: details.shoot_location || null,
                deliverables: details.deliverables || null,
              });
              if (!res.error) {
                setItem({
                  ...item,
                  idea: details.idea,
                  shoot_date: details.shoot_date || null,
                  shoot_location: details.shoot_location || null,
                  deliverables: details.deliverables || null,
                });
              }
              setDetailsMsg(res.error ?? "Saved");
            }}
          >
            Save details
          </button>
          {detailsMsg ? <span className="text-sm text-muted">{detailsMsg}</span> : null}
        </div>
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3 border-brand/30 bg-brand-soft/40">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={deep}
            onChange={(e) => setDeep(e.target.checked)}
            className="h-4 w-4 accent-brand"
          />
          Go deeper (Opus)
          <span className="text-xs text-muted">slower, costs more</span>
        </label>
        <button
          type="button"
          className="btn-primary"
          disabled={busy !== null}
          onClick={() => generate(undefined, "all")}
        >
          {busy === "all" ? "Generating..." : "Generate all sections"}
        </button>
      </section>

      {busy ? (
        <p role="status" className="text-sm text-muted">
          Working with the Creative Director. This can take a minute.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-strong">
          {error}
        </p>
      ) : null}
      {notice ? <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{notice}</p> : null}

      <SectionCard title="Concept" actions={regen("concept")}>
        {item.concept ? (
          <ConceptEditor key={`c${version}`} initial={item.concept} onSave={save("concept")} />
        ) : (
          empty
        )}
      </SectionCard>

      <SectionCard title="Locations" actions={regen("locations")}>
        {item.locations ? (
          <LocationsEditor key={`l${version}`} initial={item.locations} onSave={save("locations")} />
        ) : (
          empty
        )}
      </SectionCard>

      <SectionCard title="Shot list" actions={regen("shot_list")}>
        {item.shot_list ? (
          <ShotListEditor key={`s${version}`} initial={item.shot_list} onSave={save("shot_list")} />
        ) : (
          empty
        )}
      </SectionCard>

      <SectionCard title="Brand check">
        {item.brand_check ? (
          <BrandCheckEditor key={`b${version}`} initial={item.brand_check} onSave={save("brand_check")} />
        ) : (
          <p className="text-sm text-muted">Runs automatically after each generation.</p>
        )}
      </SectionCard>
    </div>
  );
}
