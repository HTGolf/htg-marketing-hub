"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { saveSection as saveSectionAction, updateDetails } from "@/app/(app)/items/actions";
import { SECTION_KEYS, type EditableSection, type SectionKey } from "@/lib/ai/schemas";
import type { Status } from "@/lib/constants";
import { formatDate, formatMinutes, relativeFromToday } from "@/lib/format";
import { shotTotals } from "@/lib/shots";
import type { MarketingItem } from "@/lib/types";
import {
  AlertIcon,
  ArrowLeftIcon,
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  DownloadIcon,
  FilmIcon,
  PencilIcon,
  PinIcon,
  RefreshIcon,
  SparkIcon,
} from "@/components/ui/icons";
import { Banner } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { Popover } from "./popover";
import { BrandCheckView, ConceptView, LocationsView, ShotListView } from "./read-views";
import { SectionNav } from "./section-nav";
import {
  BrandCheckEditor,
  ConceptEditor,
  EMPTY_CONCEPT,
  LocationsEditor,
  ShotListEditor,
  type SaveFn,
} from "./section-editors";
import { StatusControl } from "./status-control";

const LABEL: Record<EditableSection, string> = {
  concept: "Concept",
  locations: "Locations",
  shot_list: "Shot list",
  brand_check: "Brand check",
};
const NOUN: Record<SectionKey, string> = {
  concept: "concept",
  locations: "locations",
  shot_list: "shot list",
};
const PROGRESS: Record<SectionKey, string> = {
  concept: "Creative Director is writing the concept…",
  locations: "Creative Director is scouting locations…",
  shot_list: "Creative Director is writing the shot list…",
};

interface GenError {
  scope: "all" | SectionKey;
  message: string;
  code?: string;
}

function Spinner({ className = "" }: { className?: string }) {
  return (
    <svg className={`h-4 w-4 animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function Progress({ message, detail }: { message: string; detail: string }) {
  return (
    <div role="status" className="overflow-hidden rounded-lg border border-line bg-surface" data-testid="generating">
      <div className="h-[2px] overflow-hidden bg-surface-2">
        <div className="h-full w-2/5 animate-progress bg-brand" />
      </div>
      <div className="px-5 py-6 sm:px-6">
        <p className="flex items-center gap-3 font-medium text-ink">
          <Spinner className="text-brand" />
          {message}
        </p>
        <p className="mt-1.5 pl-7 text-[0.8125rem] text-muted">{detail}</p>
        <div className="mt-5 space-y-2.5 pl-7" aria-hidden>
          <div className="h-2.5 w-11/12 rounded-full bg-surface-2" />
          <div className="h-2.5 w-4/5 rounded-full bg-surface-2" />
          <div className="h-2.5 w-3/5 rounded-full bg-surface-2" />
        </div>
      </div>
    </div>
  );
}

function ErrorBanner({ error }: { error: GenError }) {
  return (
    <Banner tone="error" role="alert">
      {error.message}
      {error.code === "spend_cap" ? (
        <>
          {" "}
          <Link href="/settings" className="font-semibold underline underline-offset-2">
            Open Settings
          </Link>
        </>
      ) : null}
    </Banner>
  );
}

function Section({
  id,
  index,
  title,
  meta,
  actions,
  children,
}: {
  id: string;
  index?: string;
  title: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const headingId = `${id}-h`;
  return (
    <section id={id} aria-labelledby={headingId} data-section={id} className="scroll-mt-[6.5rem] pt-12 lg:scroll-mt-12 lg:pt-16">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          {index ? <p className="mb-1 font-serif text-sm text-muted tabular-nums">{index}</p> : null}
          <h2 id={headingId} className="section-title">
            {title}
          </h2>
          {meta ? <p className="mt-1 text-[0.8125rem] text-muted">{meta}</p> : null}
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

function RegenerateForm({
  section,
  exists,
  deep,
  setDeep,
  onSubmit,
  onCancel,
}: {
  section: SectionKey;
  exists: boolean;
  deep: boolean;
  setDeep: (v: boolean) => void;
  onSubmit: (instruction: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const uid = useId();
  const verb = exists ? "Regenerate" : "Generate";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(text);
      }}
      className="space-y-3"
    >
      <div>
        <label htmlFor={`${uid}-ins`} className="text-sm font-semibold text-ink">
          What should change?
        </label>
        <p className="mt-0.5 text-[0.8125rem] text-muted">Optional. Leave blank for a fresh take.</p>
      </div>
      <textarea
        id={`${uid}-ins`}
        className="field"
        rows={3}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={`e.g. "lean harder on Harry's Tour story"`}
      />
      <label className="flex items-start gap-2.5 text-[0.8125rem] text-ink-2">
        <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand" />
        <span>
          Go deeper with Opus <span className="text-muted">· slower, costs more</span>
        </span>
      </label>
      <p className="text-[0.75rem] leading-relaxed text-muted">
        Only the {NOUN[section]} is rewritten. The Brand Guardian then re-checks the whole plan.
      </p>
      <div className="flex justify-end gap-2 border-t border-line pt-3">
        <button type="button" className="btn-quiet btn-sm" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary btn-sm">
          {verb} {NOUN[section]}
        </button>
      </div>
    </form>
  );
}

function DetailsForm({
  item,
  onSaved,
  onCancel,
}: {
  item: MarketingItem;
  onSaved: (patch: Pick<MarketingItem, "idea" | "shoot_date" | "shoot_location" | "deliverables">) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState({
    idea: item.idea,
    shoot_date: item.shoot_date ?? "",
    shoot_location: item.shoot_location ?? "",
    deliverables: item.deliverables ?? "",
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const uid = useId();
  return (
    <form
      className="card mt-6 space-y-5 p-4 sm:p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        const patch = {
          idea: d.idea,
          shoot_date: d.shoot_date || null,
          shoot_location: d.shoot_location.trim() || null,
          deliverables: d.deliverables.trim() || null,
        };
        const res = await updateDetails(item.id, patch);
        setPending(false);
        if (res.error) {
          setError(res.error);
          toast.error(`Details not saved: ${res.error}`);
          return;
        }
        toast.success("Details saved");
        onSaved(patch);
      }}
    >
      <p className="font-serif text-lg">Idea and shoot details</p>
      <div>
        <label htmlFor={`${uid}-idea`} className="label">
          Idea
        </label>
        <textarea id={`${uid}-idea`} className="field" rows={4} value={d.idea} onChange={(e) => setD({ ...d, idea: e.target.value })} />
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <div>
          <label htmlFor={`${uid}-date`} className="label">
            Shoot date
          </label>
          <input
            id={`${uid}-date`}
            type="date"
            className="field"
            value={d.shoot_date}
            onChange={(e) => setD({ ...d, shoot_date: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${uid}-loc`} className="label">
            Shoot location
          </label>
          <input
            id={`${uid}-loc`}
            className="field"
            value={d.shoot_location}
            onChange={(e) => setD({ ...d, shoot_location: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${uid}-del`} className="label">
            Deliverables
          </label>
          <input
            id={`${uid}-del`}
            className="field"
            value={d.deliverables}
            onChange={(e) => setD({ ...d, deliverables: e.target.value })}
          />
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-brand-strong">
          {error}
        </p>
      ) : null}
      <div className="flex gap-3">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save details"}
        </button>
        <button type="button" className="btn-quiet" onClick={onCancel} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Fact({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 gap-3">
      <span className="mt-0.5 text-muted">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted uppercase">{label}</dt>
        <dd className="mt-1 text-[0.9375rem] text-ink">{children}</dd>
      </div>
    </div>
  );
}

export function ItemWorkspace({ initialItem, today }: { initialItem: MarketingItem; today: string }) {
  const [item, setItem] = useState(initialItem);
  const [busy, setBusy] = useState<readonly SectionKey[] | null>(null);
  const [deep, setDeep] = useState(false);
  const [editing, setEditing] = useState<Partial<Record<EditableSection, boolean>>>({});
  const [genError, setGenError] = useState<GenError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const toast = useToast();

  const anySection = Boolean(item.concept || item.locations || item.shot_list);
  const isBusy = busy !== null;

  async function generate(sections?: SectionKey[], instruction?: string) {
    const target = sections ?? SECTION_KEYS;
    const scope: GenError["scope"] = sections && sections.length === 1 ? sections[0] : "all";
    const existed = scope !== "all" && Boolean(item[scope]);
    setBusy(target);
    setGenError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/items/${item.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sections, deep, instruction: instruction?.trim() || undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Only ever show a plain sentence, never a raw API body.
        const message: string =
          typeof body.error === "string" && body.error && !/^\s*[[{]/.test(body.error)
            ? body.error
            : "Generation failed. Please try again.";
        setGenError({ scope, message, code: body.code });
        toast.error(message);
        return;
      }
      setItem(body.item);
      setEditing((e) => {
        const next = { ...e, brand_check: false };
        for (const k of target) next[k] = false;
        return next;
      });
      toast.success(
        scope === "all"
          ? "Concept, locations and shot list are ready"
          : `${LABEL[scope]} ${existed ? "regenerated" : "generated"}`,
      );
      if (body.warning) {
        setNotice(body.warning);
        toast.info(body.warning);
      }
    } catch {
      const message = "Network error. Check your connection and try again.";
      setGenError({ scope, message });
      toast.error(message);
    } finally {
      setBusy(null);
    }
  }

  function save<T>(section: EditableSection): SaveFn<T> {
    return async (value: T) => {
      const res = await saveSectionAction(item.id, section, value);
      if (res.error) {
        toast.error(`${LABEL[section]} not saved: ${res.error}`);
        return res;
      }
      setItem((prev) => ({ ...prev, [section]: value }));
      setEditing((e) => ({ ...e, [section]: false }));
      toast.success(`${LABEL[section]} saved`);
      return res;
    };
  }

  const startEdit = (s: EditableSection) => setEditing((e) => ({ ...e, [s]: true }));
  const stopEdit = (s: EditableSection) => setEditing((e) => ({ ...e, [s]: false }));

  const sectionActions = (key: SectionKey) => {
    if (editing[key]) return <span className="pill">Editing</span>;
    const exists = Boolean(item[key]);
    // Empty sections offer Generate in their empty state instead.
    if (!exists) return null;
    return (
      <>
        <Popover
          triggerClassName="btn-ghost btn-sm"
          disabled={isBusy}
          triggerContent={
            <>
              <RefreshIcon size={15} />
              Regenerate
            </>
          }
        >
          {(close) => (
            <RegenerateForm
              section={key}
              exists={exists}
              deep={deep}
              setDeep={setDeep}
              onCancel={close}
              onSubmit={(ins) => {
                close();
                void generate([key], ins);
              }}
            />
          )}
        </Popover>
        <button type="button" className="btn-ghost btn-sm" disabled={isBusy} onClick={() => startEdit(key)}>
          <PencilIcon size={15} />
          Edit
        </button>
      </>
    );
  };

  const empty = (key: SectionKey, text: string, writeOwn: () => void) => (
    <div className="rounded-lg border border-dashed border-line-strong px-5 py-8 text-center sm:py-10">
      <p className="font-serif text-lg text-ink">No {NOUN[key]} yet</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted">{text}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-dark btn-sm" disabled={isBusy} onClick={() => void generate([key])}>
          <SparkIcon size={15} />
          Generate {NOUN[key]}
        </button>
        <button type="button" className="btn-quiet btn-sm" disabled={isBusy} onClick={writeOwn}>
          Write it yourself
        </button>
      </div>
    </div>
  );

  const sectionError = (key: SectionKey) =>
    genError && genError.scope === key ? (
      <div className="mb-5">
        <ErrorBanner error={genError} />
      </div>
    ) : null;

  const detailText = "This usually takes under a minute. You can keep reading while it works.";
  const totals = shotTotals(item.shot_list);
  const relative = relativeFromToday(today, item.shoot_date);

  return (
    <div>
      {/* ------------------------------------------------------------ Header */}
      <header>
        <Link href="/items" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeftIcon size={16} />
          Items
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <span className="pill">{item.category}</span>
          <span className="pill">{item.product_line}</span>
        </div>
        <h1 id="item-title" className="page-title mt-4 max-w-4xl text-balance">
          {item.title}
        </h1>
        {item.idea && !detailsOpen ? (
          <p className="mt-4 max-w-3xl text-[1.0625rem] leading-relaxed text-ink-2">{item.idea}</p>
        ) : null}

        {detailsOpen ? (
          <DetailsForm
            item={item}
            onCancel={() => setDetailsOpen(false)}
            onSaved={(patch) => {
              setItem((prev) => ({ ...prev, ...patch }));
              setDetailsOpen(false);
            }}
          />
        ) : (
          <div className="mt-7 flex flex-col gap-4 border-y border-line py-5 md:flex-row md:items-start md:justify-between">
            <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4 lg:gap-x-8">
              <Fact icon={<CalendarIcon size={17} />} label="Shoot date">
                {item.shoot_date ? (
                  <>
                    {formatDate(item.shoot_date)}
                    {relative ? <span className="mt-0.5 block text-[0.8125rem] text-muted">{relative}</span> : null}
                  </>
                ) : (
                  <span className="text-muted">Not set</span>
                )}
              </Fact>
              <Fact icon={<PinIcon size={17} />} label="Location">
                {item.shoot_location || <span className="text-muted">Not set</span>}
              </Fact>
              <Fact icon={<FilmIcon size={17} />} label="Deliverables">
                {item.deliverables || <span className="text-muted">Not set</span>}
              </Fact>
              <Fact icon={<ClockIcon size={17} />} label="Shoot time">
                {item.shot_list?.length ? (
                  <a href="#shot-list" className="block tabular-nums hover:underline hover:decoration-line-strong hover:underline-offset-4">
                    {formatMinutes(totals.total)}
                    <span className="mt-0.5 block text-[0.8125rem] text-muted">
                      {formatMinutes(totals.must)} must-have
                    </span>
                  </a>
                ) : (
                  <span className="text-muted">No shot list yet</span>
                )}
              </Fact>
            </dl>
            <button type="button" className="btn-quiet btn-sm -ml-3 self-start md:ml-0" onClick={() => setDetailsOpen(true)}>
              <PencilIcon size={15} />
              Edit details
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
          <StatusControl
            itemId={item.id}
            status={item.status}
            onChange={(s: Status) => setItem((prev) => ({ ...prev, status: s }))}
          />
          <div className="flex w-full gap-2 sm:w-auto">
            <a href={`/api/items/${item.id}/pdf`} className="btn-ghost flex-1 sm:flex-none">
              <DownloadIcon size={16} />
              Export PDF
            </a>
            <div className="flex flex-1 sm:flex-none">
              <button
                type="button"
                className="btn-primary flex-1 rounded-r-none"
                disabled={isBusy}
                onClick={() => void generate()}
              >
                {isBusy && busy.length > 1 ? <Spinner /> : <SparkIcon size={16} />}
                {isBusy && busy.length > 1 ? "Generating…" : anySection ? "Regenerate all" : "Generate"}
              </button>
              <Popover
                label="Generation options"
                disabled={isBusy}
                triggerClassName="btn-primary rounded-l-none border-l border-paper/30 px-2.5"
                triggerContent={<ChevronDownIcon size={16} />}
                panelClassName="w-[min(20rem,calc(100vw-2rem))]"
              >
                {() => (
                  <div className="space-y-2">
                    <label className="flex items-start gap-2.5 text-sm text-ink">
                      <input
                        type="checkbox"
                        checked={deep}
                        onChange={(e) => setDeep(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-brand"
                      />
                      <span>
                        <span className="font-semibold">Go deeper with Opus</span>
                        <span className="mt-0.5 block text-[0.8125rem] text-muted">
                          Slower and costs more. Worth it for a big launch.
                        </span>
                      </span>
                    </label>
                  </div>
                )}
              </Popover>
            </div>
          </div>
        </div>
        {item.brand_check ? (
          <a
            href="#brand-check"
            data-testid="brand-summary"
            className={`group mt-5 flex items-center gap-3 rounded-md border px-4 py-2.5 text-sm transition-colors ${
              item.brand_check.verdict === "pass"
                ? "border-ok-line bg-ok-soft text-ok"
                : "border-warn-line bg-warn-soft text-warn"
            }`}
          >
            {item.brand_check.verdict === "pass" ? <CheckIcon size={16} strokeWidth={2.2} /> : <AlertIcon size={16} strokeWidth={2} />}
            <span className="min-w-0 flex-1 font-semibold">
              {item.brand_check.verdict === "pass" ? "Passes the brand check" : "Flagged by the Brand Guardian"}
              {item.brand_check.notes.length > 0 ? (
                <span className="font-normal whitespace-nowrap text-ink-2">
                  {" "}
                  · {item.brand_check.notes.length} {item.brand_check.notes.length === 1 ? "note" : "notes"}
                </span>
              ) : null}
            </span>
            <span className="hidden text-[0.8125rem] font-medium text-ink underline decoration-line-strong underline-offset-4 group-hover:decoration-ink sm:inline">
              View details
            </span>
            <ChevronRightIcon size={16} className="shrink-0 text-ink-2 sm:hidden" />
          </a>
        ) : null}
        {deep ? <p className="mt-2 text-right text-[0.8125rem] text-muted">Using Opus for the next generation.</p> : null}
        {genError?.scope === "all" ? (
          <div className="mt-5">
            <ErrorBanner error={genError} />
          </div>
        ) : null}
      </header>

      <SectionNav title={item.title} />

      {/* ------------------------------------------------------------ Concept */}
      <Section id="concept" index="01" title="Concept" actions={sectionActions("concept")}>
        {sectionError("concept")}
        {busy?.includes("concept") ? (
          <Progress message={PROGRESS.concept} detail={detailText} />
        ) : editing.concept ? (
          <ConceptEditor initial={item.concept ?? EMPTY_CONCEPT} onSave={save("concept")} onCancel={() => stopEdit("concept")} />
        ) : item.concept ? (
          <ConceptView concept={item.concept} />
        ) : (
          empty("concept", "The hook, story, key message and proof, written in the brand's voice.", () => startEdit("concept"))
        )}
      </Section>

      {/* ------------------------------------------------------------ Locations */}
      <Section
        id="locations"
        index="02"
        title="Locations"
        meta={item.locations?.length ? `${item.locations.length} options` : undefined}
        actions={sectionActions("locations")}
      >
        {sectionError("locations")}
        {busy?.includes("locations") ? (
          <Progress message={PROGRESS.locations} detail={detailText} />
        ) : editing.locations ? (
          <LocationsEditor initial={item.locations ?? []} onSave={save("locations")} onCancel={() => stopEdit("locations")} />
        ) : item.locations ? (
          <LocationsView locations={item.locations} bookedVenue={item.shoot_location} />
        ) : (
          empty("locations", "Three location options, each with what to confirm before booking.", () => startEdit("locations"))
        )}
      </Section>

      {/* ------------------------------------------------------------ Shot list */}
      <Section
        id="shot-list"
        index="03"
        title="Shot list"
        meta={item.shot_list?.length ? `${totals.count} shots · ${formatMinutes(totals.total)}` : undefined}
        actions={sectionActions("shot_list")}
      >
        {sectionError("shot_list")}
        {busy?.includes("shot_list") ? (
          <Progress message={PROGRESS.shot_list} detail={detailText} />
        ) : editing.shot_list ? (
          <ShotListEditor initial={item.shot_list ?? []} onSave={save("shot_list")} onCancel={() => stopEdit("shot_list")} />
        ) : item.shot_list ? (
          <ShotListView shots={item.shot_list} />
        ) : (
          empty("shot_list", "Every setup with framing, talent, product, props, minutes and priority.", () => startEdit("shot_list"))
        )}
      </Section>

      {/* ------------------------------------------------------------ Brand check (last, matching the section nav) */}
      <Section
        id="brand-check"
        index="04"
        title="Brand check"
        meta="The Brand Guardian reviews the plan against the brand vision after every generation."
        actions={
          editing.brand_check ? (
            <span className="pill">Editing</span>
          ) : item.brand_check ? (
            <button type="button" className="btn-ghost btn-sm" disabled={isBusy} onClick={() => startEdit("brand_check")}>
              <PencilIcon size={15} />
              Edit
            </button>
          ) : null
        }
      >
        {notice ? (
          <div className="mb-4">
            <Banner tone="warn">{notice}</Banner>
          </div>
        ) : null}
        {isBusy ? (
          <Progress message="Brand Guardian is waiting to review the plan…" detail="It runs as soon as the Creative Director finishes." />
        ) : editing.brand_check && item.brand_check ? (
          <BrandCheckEditor initial={item.brand_check} onSave={save("brand_check")} onCancel={() => stopEdit("brand_check")} />
        ) : item.brand_check ? (
          <BrandCheckView check={item.brand_check} />
        ) : (
          <p className="rounded-lg border border-dashed border-line-strong px-5 py-5 text-sm text-muted">
            No check yet. It runs automatically after each generation.
          </p>
        )}
      </Section>
    </div>
  );
}
