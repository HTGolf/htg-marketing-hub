"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { saveClarifications, saveSection as saveSectionAction, updateDetails } from "@/app/(app)/items/actions";
import type { IntakeQuestion } from "@/lib/ai/helper-output";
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
import { BriefPanel } from "./brief-panel";
import { IntakeDialog, type IntakeAnswers } from "./intake-dialog";
import { Popover } from "@/components/ui/popover";
import { References, type ReferencesInitial } from "./references";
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
import { HandoffButton } from "@/components/agents/handoff";
import { SuggestionsPanel } from "@/components/suggestions/suggestions-panel";
import type { SuggestionState } from "@/lib/suggestions/types";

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
    <div role="status" className="card overflow-hidden" data-testid="generating">
      <div className="h-[2px] overflow-hidden bg-panel-2">
        <div className="h-full w-2/5 animate-progress bg-brand-hi shadow-[0_0_12px_var(--brand-glow)]" />
      </div>
      <div className="px-5 py-6 sm:px-6">
        <p className="flex items-center gap-3 font-medium text-fg">
          <Spinner className="text-brand-hi" />
          {message}
        </p>
        <p className="mt-1.5 pl-7 text-[0.8125rem] text-muted">{detail}</p>
        <div className="mt-5 space-y-2.5 pl-7" aria-hidden>
          <div className="h-2.5 w-11/12 animate-pulse rounded-full bg-panel-2" />
          <div className="h-2.5 w-4/5 animate-pulse rounded-full bg-panel-2" />
          <div className="h-2.5 w-3/5 animate-pulse rounded-full bg-panel-2" />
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
  kicker,
  title,
  meta,
  actions,
  children,
}: {
  id: string;
  index?: string;
  kicker?: string;
  title: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const headingId = `${id}-h`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      data-section={id}
      className="scroll-mt-[7.5rem] pt-12 lg:scroll-mt-[8.5rem] lg:pt-14"
    >
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-4">
        <div className="min-w-0">
          {index ? (
            <p className="eyebrow mb-2">
              <span className="font-mono text-brand-hi">{index}</span>
              {kicker ? <> · {kicker}</> : null}
            </p>
          ) : null}
          <h2 id={headingId} className="section-title">
            {title}
          </h2>
          {meta ? <p className="mt-1.5 text-sm text-muted tabular-nums">{meta}</p> : null}
        </div>
        {actions ? <div className="flex w-full items-center gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">{actions}</div> : null}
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
        <label htmlFor={`${uid}-ins`} className="text-sm font-semibold text-fg">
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
      <label className="flex items-start gap-2.5 text-[0.8125rem] text-fg-2">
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
      <p className="text-lg font-semibold tracking-[-0.02em]">Idea and shoot details</p>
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
        <p role="alert" className="text-sm font-medium text-bad">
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
    <div className="flex min-w-0 gap-3 px-4 py-4 sm:px-5 sm:py-[1.125rem]">
      <span className="mt-px hidden text-muted sm:block">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[0.71875rem] font-semibold tracking-[0.12em] text-muted uppercase">{label}</dt>
        <dd className="mt-1.5 text-[0.9375rem] font-medium text-fg tabular-nums">{children}</dd>
      </div>
    </div>
  );
}

export function ItemWorkspace({
  initialItem,
  today,
  photos,
  imagesConfigured,
  imagesNotConnectedMessage,
  suggestions,
  aiConfigured,
  aiNotConnectedMessage,
}: {
  initialItem: MarketingItem;
  today: string;
  photos: ReferencesInitial;
  imagesConfigured: boolean;
  imagesNotConnectedMessage: string;
  suggestions: SuggestionState;
  aiConfigured: boolean;
  aiNotConnectedMessage: string;
}) {
  const [item, setItem] = useState(initialItem);
  const [checking, setChecking] = useState(false);
  const [intake, setIntake] = useState<{ key: number; questions: IntakeQuestion[] } | null>(null);
  const [savingAnswers, setSavingAnswers] = useState(false);
  const intakeRound = useRef(0);
  const [busy, setBusy] = useState<readonly SectionKey[] | null>(null);
  const [deep, setDeep] = useState(false);
  const [editing, setEditing] = useState<Partial<Record<EditableSection, boolean>>>({});
  const [genError, setGenError] = useState<GenError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const toast = useToast();

  const anySection = Boolean(item.concept || item.locations || item.shot_list);
  const isBusy = busy !== null || checking || savingAnswers;

  /**
   * Generate (or Regenerate all): first a cheap check for clarifying questions. Any failure or "ready"
   * goes straight on to generation; the check never blocks it.
   */
  async function generateAll() {
    setChecking(true);
    setGenError(null);
    let questions: IntakeQuestion[] = [];
    try {
      const res = await fetch(`/api/items/${item.id}/intake`, { method: "POST" });
      const body = res.ok ? await res.json().catch(() => null) : null;
      if (body && body.ready === false && Array.isArray(body.questions)) questions = body.questions as IntakeQuestion[];
    } catch {
      // Network trouble with the check: generate anyway.
    } finally {
      setChecking(false);
    }
    if (questions.length) {
      intakeRound.current += 1;
      setIntake({ key: intakeRound.current, questions });
      return;
    }
    void generate();
  }

  async function finishIntake(answers: IntakeAnswers | null) {
    const asked = intake?.questions ?? [];
    setSavingAnswers(true);
    const pairs = answers ? answers.pairs : asked.map((q) => ({ question: q.question, answer: "" }));
    const res = await saveClarifications(item.id, pairs).catch(() => ({ error: "Network error", brief: undefined }));
    setSavingAnswers(false);
    if (res.error) {
      // Saving the answers is a nicety; generation still goes ahead.
      toast.info("Your answers couldn't be saved to the brief, but generation is going ahead.");
    } else if (res.brief !== undefined) {
      setItem((prev) => ({ ...prev, brief: res.brief }));
    }
    setIntake(null);
    void generate();
  }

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
    if (editing[key]) return <span className="pill border-brand-line text-fg">Editing</span>;
    const exists = Boolean(item[key]);
    // Empty sections offer Generate in their empty state instead.
    if (!exists) return null;
    return (
      <>
        <Popover
          triggerClassName="btn-ghost btn-sm w-full"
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
    <div className="empty-state py-10">
      <span className="empty-icon" aria-hidden>
        <SparkIcon size={20} />
      </span>
      <p className="empty-title">No {NOUN[key]} yet</p>
      <p className="empty-text">{text}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-secondary btn-sm" disabled={isBusy} onClick={() => void generate([key])}>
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
        <Link href="/items" className="mb-5 inline-flex min-h-8 items-center gap-1.5 rounded-sm text-[0.84375rem] text-muted transition-colors hover:text-fg">
          <ArrowLeftIcon size={16} />
          Items
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <span className="pill">{item.category}</span>
          <span className="pill">{item.product_line}</span>
        </div>
        <div className="mt-4 grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="min-w-0">
            <h1
              id="item-title"
              className="max-w-4xl text-[2.375rem] leading-[1.02] font-[650] tracking-[-0.045em] text-balance text-fg sm:text-[3.25rem] lg:text-[3.75rem]"
            >
              {item.title}
            </h1>
            {item.idea && !detailsOpen ? (
              <p className="mt-4 max-w-3xl text-[1rem] leading-relaxed text-fg-2 sm:text-[1.0625rem]">{item.idea}</p>
            ) : null}
          </div>
          <div className="flex w-full flex-wrap gap-2.5 sm:w-auto lg:flex-nowrap">
            <HandoffButton itemId={item.id} itemTitle={item.title} className="btn-ghost flex-1 sm:flex-none" disabled={!aiConfigured} />
            <a href={`/api/items/${item.id}/pdf`} className="btn-ghost flex-1 sm:flex-none">
              <DownloadIcon size={16} />
              Export PDF
            </a>
            <div className="flex flex-1 sm:flex-none">
              <button
                type="button"
                className="btn-primary flex-1 rounded-r-none"
                disabled={isBusy}
                onClick={() => void generateAll()}
              >
                {checking || (busy && busy.length > 1) ? <Spinner /> : <SparkIcon size={16} />}
                {checking ? "Checking the brief…" : busy && busy.length > 1 ? "Generating…" : anySection ? "Regenerate all" : "Generate"}
              </button>
              <Popover
                label="Generation options"
                disabled={isBusy}
                triggerClassName="btn-primary rounded-l-none border-l-black/25 px-2.5"
                triggerContent={<ChevronDownIcon size={16} />}
                panelClassName="w-[min(20rem,calc(100vw-2rem))]"
              >
                {() => (
                  <div className="space-y-2">
                    <label className="flex items-start gap-2.5 text-sm text-fg">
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
        {deep ? <p className="mt-2 text-right text-[0.8125rem] text-muted">Using Opus for the next generation.</p> : null}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <StatusControl
            itemId={item.id}
            status={item.status}
            onChange={(s: Status) => setItem((prev) => ({ ...prev, status: s }))}
          />
          {detailsOpen ? null : (
            <button type="button" className="btn-quiet btn-sm" onClick={() => setDetailsOpen(true)}>
              <PencilIcon size={15} />
              Edit details
            </button>
          )}
          <Link href={`/studio?item=${item.id}`} className="btn-secondary btn-sm">Edit video</Link>
          <Link href={`/email?item=${item.id}`} className="btn-secondary btn-sm">Create email</Link>
        </div>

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
          <dl className="card mt-3 grid grid-cols-2 overflow-hidden lg:grid-cols-4 [&>*]:border-line max-lg:[&>*:nth-child(even)]:border-l max-lg:[&>*:nth-child(n+3)]:border-t lg:[&>*+*]:border-l">
            <Fact icon={<CalendarIcon size={18} />} label="Shoot date">
              {item.shoot_date ? (
                <>
                  {formatDate(item.shoot_date)}
                  {relative ? <span className="mt-0.5 block text-[0.8125rem] font-normal text-muted">{relative}</span> : null}
                </>
              ) : (
                <span className="font-normal text-muted">Not set</span>
              )}
            </Fact>
            <Fact icon={<PinIcon size={18} />} label="Location">
              {item.shoot_location || <span className="font-normal text-muted">Not set</span>}
            </Fact>
            <Fact icon={<FilmIcon size={18} />} label="Deliverables">
              {item.deliverables || <span className="font-normal text-muted">Not set</span>}
            </Fact>
            <Fact icon={<ClockIcon size={18} />} label="Shoot time">
              {item.shot_list?.length ? (
                <a href="#shot-list" className="block rounded-sm hover:underline hover:decoration-line-bright hover:underline-offset-4">
                  {formatMinutes(totals.total)}
                  <span className="mt-0.5 block text-[0.8125rem] font-normal text-muted">
                    {formatMinutes(totals.must)} must-have
                  </span>
                </a>
              ) : (
                <span className="font-normal text-muted">No shot list yet</span>
              )}
            </Fact>
          </dl>
        )}

        {detailsOpen ? null : (
          <BriefPanel
            itemId={item.id}
            category={item.category}
            productLine={item.product_line}
            brief={item.brief}
            onSaved={(brief) => setItem((prev) => ({ ...prev, brief }))}
          />
        )}

        {item.brand_check ? (
          <a
            href="#brand-check"
            data-testid="brand-summary"
            className={`group mt-3 flex min-h-11 items-center gap-3 rounded-lg border px-4 py-2.5 text-sm transition-colors duration-200 ${
              item.brand_check.verdict === "pass"
                ? "border-good-line bg-good-wash hover:bg-good/15"
                : "border-warn-line bg-warn-wash hover:bg-warn/15"
            }`}
          >
            {item.brand_check.verdict === "pass" ? (
              <CheckIcon size={17} strokeWidth={2.2} className="shrink-0 text-good" />
            ) : (
              <AlertIcon size={17} strokeWidth={2} className="shrink-0 text-warn" />
            )}
            <span className="min-w-0 flex-1">
              <span className={`font-semibold ${item.brand_check.verdict === "pass" ? "text-good" : "text-warn"}`}>
                {item.brand_check.verdict === "pass" ? "Passes the brand check" : "Flagged by the Brand Guardian"}
              </span>
              {item.brand_check.notes.length > 0 ? (
                <span className="whitespace-nowrap text-fg-2">
                  {" "}
                  · {item.brand_check.notes.length} {item.brand_check.notes.length === 1 ? "note" : "notes"}
                </span>
              ) : null}
            </span>
            <span className="hidden text-[0.8125rem] font-medium text-fg group-hover:underline group-hover:underline-offset-4 sm:inline">
              View details
            </span>
            <ChevronRightIcon size={16} className="shrink-0 text-fg-2 sm:hidden" />
          </a>
        ) : null}
        {genError?.scope === "all" ? (
          <div className="mt-5">
            <ErrorBanner error={genError} />
          </div>
        ) : null}
      </header>

      <SectionNav title={item.title} flagged={item.brand_check?.verdict === "flag"} />

      {/* ------------------------------------------------------------ Saved AI suggestions */}
      <Section
        id="improve"
        index="01"
        kicker="Advice"
        title="How to improve"
      >
        <SuggestionsPanel
          scope="item"
          scopeKey={item.id}
          initial={suggestions}
          aiConfigured={aiConfigured}
          aiNotConnectedMessage={aiNotConnectedMessage}
          intro="Ideas to sharpen this piece and get it live, from what is written on this page only."
          busyText="Reading the brief and plan and writing suggestions…"
          recheck={item.updated_at}
          heading={false}
        />
      </Section>

      {/* ------------------------------------------------------------ References */}
      <Section
        id="references"
        index="02"
        kicker="Direction"
        title="References"
        meta="Example photos for the look you want. The Creative Director sees up to six when it plans."
      >
        <References
          itemId={item.id}
          initial={photos}
          imagesConfigured={imagesConfigured}
          imagesNotConnectedMessage={imagesNotConnectedMessage}
        />
      </Section>

      {/* ------------------------------------------------------------ Concept */}
      <Section id="concept" index="03" kicker="Creative" title="Concept" actions={sectionActions("concept")}>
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
        index="04"
        kicker="Scouting"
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
        index="05"
        kicker="Production"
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
        index="06"
        kicker="Review"
        title="Brand check"
        meta="The Brand Guardian reviews the plan against the brand vision after every generation."
        actions={
          editing.brand_check ? (
            <span className="pill border-brand-line text-fg">Editing</span>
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
        {busy !== null ? (
          <Progress message="Brand Guardian is waiting to review the plan…" detail="It runs as soon as the Creative Director finishes." />
        ) : editing.brand_check && item.brand_check ? (
          <BrandCheckEditor initial={item.brand_check} onSave={save("brand_check")} onCancel={() => stopEdit("brand_check")} />
        ) : item.brand_check ? (
          <BrandCheckView check={item.brand_check} />
        ) : (
          <p className="rounded-xl border border-dashed border-line-strong px-5 py-6 text-sm text-muted">
            No check yet. It runs automatically after each generation.
          </p>
        )}
      </Section>

      <IntakeDialog
        key={intake?.key ?? 0}
        questions={intake?.questions ?? null}
        busy={savingAnswers}
        onAnswer={(a) => void finishIntake(a)}
        onSkip={() => void finishIntake(null)}
        onClose={() => setIntake(null)}
      />
    </div>
  );
}
