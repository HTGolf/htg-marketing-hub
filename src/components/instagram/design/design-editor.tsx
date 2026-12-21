"use client";

/* eslint-disable @next/next/no-img-element -- signed storage links */

import "@fontsource-variable/space-grotesk/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import "@fontsource-variable/inter/wght-italic.css";
import "@fontsource-variable/fraunces/wght.css";
import "@fontsource-variable/fraunces/wght-italic.css";
import "@fontsource-variable/oswald/wght.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Banner } from "@/components/ui/page-header";
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, CopyIcon, DownloadIcon, ImageIcon, PlusIcon, SparkIcon, TrashIcon, UploadIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  BRAND_COLORS,
  DESIGN_FONTS,
  FONT_KEYS,
  LAYOUTS,
  NO_ADJUST,
  THEMES,
  WEBSITE_BODY,
  WEBSITE_HEADLINE,
  WEBSITE_LABEL,
  applyLayout,
  applyTheme,
  applyWebsiteType,
  clampWeight,
  contrastText,
  designPaths,
  effectivePixels,
  generatorAspect,
  groupPhotos,
  imageLayer,
  imageLayers,
  layerId,
  layoutByKey,
  panFocus,
  shapeLayer,
  stylePrompt,
  textLayer,
  variations,
  type Design,
  type FontKey,
  type ImageLayer,
  type ImageSrc,
  type Layer,
  type ShapeLayer,
  type TextLayer,
} from "@/lib/instagram/design";
import type { AiDesignOption } from "@/lib/instagram/ai-design";
import type { TemplateView } from "@/lib/instagram/design-store";
import { MAX_CAROUSEL, OUTPUT_SIZE, RATIO_LABEL } from "@/lib/instagram/rules";
import { INSTAGRAM_BUCKET, type CropRatio, type PostStatus } from "@/lib/instagram/types";
import { createClient } from "@/lib/supabase/client";
import { hitsBox, loadDesignFonts, loadImage, renderDesign, renderJpeg, type Bounds } from "./render";

/** A photo the team can put in a frame: one of this post's photos, or a marketing item's reference photo. */
export interface DesignPhoto {
  kind: "media" | "photo";
  id: string;
  url: string;
  label: string;
  group: string;
}

interface Props {
  post: { id: string; ratio: CropRatio; status: PostStatus; itemId: string | null; mediaCount: number };
  mediaId: string | null;
  initial: Design | null;
  urls: Record<string, string>;
  templates: TemplateView[];
  postPhotos: DesignPhoto[];
  refs: DesignPhoto[];
  items: { id: string; title: string }[];
  imagesConfigured: boolean;
  setupMissing: boolean;
  /** A flat slide to rebuild in the brand fonts (its id is also `mediaId`, so saving replaces it). */
  rebuild?: { mediaId: string; url: string; number: number } | null;
}

type Tab = "layouts" | "ai" | "templates" | "photos" | "text" | "brand";
type Drag = { mode: "move" | "resize" | "pan"; id: string; x: number; y: number; start: Layer; W: number; H: number };

const TABS: { key: Tab; label: string }[] = [
  { key: "layouts", label: "Layouts" },
  { key: "ai", label: "AI design" },
  { key: "templates", label: "Templates" },
  { key: "photos", label: "Photos" },
  { key: "text", label: "Text" },
  { key: "brand", label: "Shapes" },
];

async function readJson(res: Response | null): Promise<Record<string, unknown>> {
  if (!res) return { error: "Couldn't reach the hub. Check your connection." };
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

const postJson = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SHAPE_NAMES: Record<ShapeLayer["kind"], string> = { rect: "Block", ellipse: "Circle or oval", "fade-up": "Fade from the bottom", "fade-down": "Fade from the top", line: "Line" };
const ROLE_NAMES: Record<TextLayer["role"], string> = { headline: "headline", sub: "subheading", tag: "tag", body: "body text", footer: "footer" };
const WEIGHT_NAMES: Record<number, string> = { 100: "Thin", 200: "Extra light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" };
const weightName = (v: number) => `${WEIGHT_NAMES[v] ?? ""} ${v}`.trim();
const pctFmt = (v: number) => `${Math.round(v * 100)}%`;
type AlignKey = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";
const ALIGN_ACTIONS: { key: AlignKey; label: string; title: string }[] = [
  { key: "left", label: "Left", title: "Line up with the left margin" },
  { key: "hcenter", label: "Centre", title: "Centre across the slide" },
  { key: "right", label: "Right", title: "Line up with the right margin" },
  { key: "top", label: "Top", title: "Line up with the top margin" },
  { key: "vcenter", label: "Middle", title: "Centre down the slide" },
  { key: "bottom", label: "Bottom", title: "Line up with the bottom margin" },
];
/** The website's margin, as a fraction of the slide width (about 70 px at 1080). */
const MARGIN = 0.065;

/** The website type for a text layer's role: display headlines, mono tags and footers, Inter for the rest. */
function websiteStyleFor(l: TextLayer): Partial<TextLayer> {
  if (l.role === "headline") return { ...WEBSITE_HEADLINE };
  if (l.role === "tag" || l.role === "footer") return { ...WEBSITE_LABEL, ...(l.pill ? { pill: { ...l.pill, radius: 0.15 } } : {}) };
  return { ...WEBSITE_BODY };
}

/** A design thumbnail drawn with the same renderer as the slide. */
function DesignThumb({ design, ratio, lookup, version, testId }: { design: Design; ratio: CropRatio; lookup: (p: string) => HTMLImageElement | null; version: number; testId?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const out = OUTPUT_SIZE[ratio];
  const W = 160;
  const H = Math.round((W * out.height) / out.width);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    let alive = true;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = W * dpr;
    c.height = H * dpr;
    const draw = () => {
      if (!alive) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderDesign(ctx, design, W, H, lookup);
    };
    draw();
    loadDesignFonts(design).then(draw);
    return () => {
      alive = false;
    };
  }, [design, H, lookup, version]);
  return <canvas ref={ref} className="block h-auto w-full rounded-sm" style={{ aspectRatio: `${W} / ${H}` }} aria-hidden data-testid={testId} />;
}

function Swatches({ value, onChange, label, testId }: { value: string; onChange: (hex: string) => void; label: string; testId?: string }) {
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={label} data-testid={testId}>
        {BRAND_COLORS.map((c) => (
          <button
            key={c.hex}
            type="button"
            role="radio"
            aria-checked={value.toUpperCase() === c.hex}
            aria-label={c.name}
            title={c.name}
            onClick={() => onChange(c.hex)}
            className={`h-7 w-7 rounded-full border ${value.toUpperCase() === c.hex ? "border-fg ring-2 ring-brand-hi" : "border-line-strong"}`}
            style={{ background: c.hex }}
          />
        ))}
        <label className="relative h-7 w-7 cursor-pointer overflow-hidden rounded-full border border-line-strong" title="Any colour">
          <span className="sr-only">Any colour</span>
          <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute -inset-2 h-12 w-12 cursor-pointer" />
        </label>
        <HexInput value={value} onChange={onChange} label={`${label} hex`} testId={testId ? `${testId}-hex` : undefined} />
      </div>
    </div>
  );
}

/** A hex colour typed by hand (#BC133E). Applies once it is a full colour. */
function HexInput({ value, onChange, label, testId }: { value: string; onChange: (hex: string) => void; label: string; testId?: string }) {
  const [text, setText] = useState(value.toUpperCase());
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setText(value.toUpperCase());
  }
  return (
    <input
      className="field h-7 w-[5.5rem] px-1.5 font-mono text-[0.75rem] uppercase"
      value={text}
      maxLength={7}
      aria-label={label}
      spellCheck={false}
      onChange={(e) => {
        const v = e.target.value.trim();
        const t = v.startsWith("#") ? v : `#${v}`;
        setText(t.toUpperCase());
        if (/^#[0-9a-fA-F]{6}$/.test(t)) onChange(t.toUpperCase());
      }}
      onBlur={() => setText(value.toUpperCase())}
      data-testid={testId}
    />
  );
}

/** A number typed by hand, with a unit. Commits on Enter or when the field loses focus. */
function NumberInput({ label, value, onChange, unit, min, max, step = 1, testId }: { label: string; value: number; onChange: (v: number) => void; unit?: string; min?: number; max?: number; step?: number; testId?: string }) {
  const [text, setText] = useState(String(value));
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setText(String(value));
  }
  const apply = () => {
    const n = Number(text);
    if (!Number.isFinite(n) || text.trim() === "") return setText(String(value));
    const c = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    if (c !== value) onChange(c);
    setText(String(c));
  };
  return (
    <label className="block min-w-0">
      <span className="label">{label}</span>
      <span className="relative block">
        <input
          className="field pr-8 tabular-nums"
          inputMode="decimal"
          type="number"
          step={step}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={apply}
          onKeyDown={(e) => e.key === "Enter" && apply()}
          data-testid={testId}
        />
        {unit ? <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[0.75rem] text-muted">{unit}</span> : null}
      </span>
    </label>
  );
}

/** A collapsible group of controls in the right-hand panel. */
function Section({ title, children, open = false, testId }: { title: string; children: React.ReactNode; open?: boolean; testId?: string }) {
  return (
    <details className="group border-t border-line pt-3" open={open} data-testid={testId}>
      <summary className="mb-2 cursor-pointer list-none text-[0.8125rem] font-semibold text-fg select-none">
        <span className="mr-1 inline-block transition-transform group-open:rotate-90" aria-hidden>
          ›
        </span>
        {title}
      </summary>
      <div className="space-y-3">{children}</div>
    </details>
  );
}

function Toggle({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <label className="flex items-center gap-2 text-[0.8125rem]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      {label}
    </label>
  );
}

function Slider({ label, value, min, max, step, onChange, format, testId }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string; testId?: string }) {
  return (
    <label className="block">
      <span className="label flex justify-between">
        <span>{label}</span>
        <span className="text-muted tabular-nums">{format ? format(value) : value}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-brand" data-testid={testId} />
    </label>
  );
}

export function DesignEditor({ post, mediaId: initialMediaId, initial, urls: initialUrls, templates: initialTemplates, postPhotos, refs, items, imagesConfigured, setupMissing, rebuild = null }: Props) {
  const router = useRouter();
  const toast = useToast();
  const out = OUTPUT_SIZE[post.ratio];
  const aspect = out.width / out.height;
  const readOnly = post.status === "publishing" || post.status === "published";

  // ---------------------------------------------------------------- document and history
  const [history, setHistory] = useState<{ stack: Design[]; index: number }>(() => ({ stack: [initial ?? layoutByKey(rebuild ? "card" : "hero")!.build()], index: 0 }));
  const design = history.stack[history.index];
  const [draft, setDraft] = useState<Design | null>(null);
  const shown = draft ?? design;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = shown.layers.find((l) => l.id === selectedId) ?? null;
  const [mediaId, setMediaId] = useState(initialMediaId);
  const [savedOnce, setSavedOnce] = useState<string | null>(initial ? JSON.stringify(initial) : null);
  const dirty = savedOnce !== JSON.stringify(design);

  const commit = useCallback((next: Design) => {
    setDraft(null);
    setHistory((h) => {
      const stack = [...h.stack.slice(0, h.index + 1), next].slice(-60);
      return { stack, index: stack.length - 1 };
    });
  }, []);
  const undo = () => setHistory((h) => ({ ...h, index: Math.max(0, h.index - 1) }));
  const redo = () => setHistory((h) => ({ ...h, index: Math.min(h.stack.length - 1, h.index + 1) }));

  const updateLayer = useCallback(
    (id: string, patch: Partial<TextLayer> | Partial<ImageLayer> | Partial<ShapeLayer>, live = false) => {
      const base = draft ?? design;
      const next: Design = { ...base, layers: base.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) };
      if (live) setDraft(next);
      else commit(next);
    },
    [commit, design, draft],
  );

  // ---------------------------------------------------------------- images
  const urls = useRef<Record<string, string>>({ ...initialUrls });
  const cache = useRef(new Map<string, HTMLImageElement>());
  const loading = useRef(new Set<string>());
  const [imgVersion, setImgVersion] = useState(0);
  const [imgErrors, setImgErrors] = useState<string[]>([]);
  const lookup = useCallback((p: string) => cache.current.get(p) ?? null, []);

  const ensureImages = useCallback(async (paths: string[]) => {
    await Promise.all(
      paths.map(async (p) => {
        if (cache.current.has(p) || loading.current.has(p)) return;
        const url = urls.current[p];
        if (!url) return;
        loading.current.add(p);
        try {
          cache.current.set(p, await loadImage(url));
          setImgVersion((v) => v + 1);
        } catch {
          setImgErrors((e) => (e.includes(p) ? e : [...e, p]));
        } finally {
          loading.current.delete(p);
        }
      }),
    );
  }, []);

  const [templates, setTemplates] = useState(initialTemplates);
  useEffect(() => {
    ensureImages([...designPaths(shown), ...templates.flatMap((t) => designPaths(t.design))]);
  }, [shown, templates, ensureImages]);

  /** Every image ready (waiting for any still loading), for saving. */
  async function imagesReady(d: Design): Promise<boolean> {
    const paths = designPaths(d);
    await ensureImages(paths);
    for (let i = 0; i < 100 && paths.some((p) => loading.current.has(p)); i++) await sleep(100);
    return paths.every((p) => cache.current.has(p));
  }

  // ---------------------------------------------------------------- stage
  const stageBox = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [dispW, setDispW] = useState(480);
  const dispH = Math.round(dispW / aspect);
  const [bounds, setBounds] = useState<Bounds>(new Map());
  const [fontsTick, setFontsTick] = useState(0);
  const [panMode, setPanMode] = useState(false);
  const drag = useRef<Drag | null>(null);

  useEffect(() => {
    const el = stageBox.current;
    if (!el) return;
    const fit = () => {
      const maxW = el.clientWidth;
      const maxH = Math.max(320, Math.min(window.innerHeight - 220, 760));
      setDispW(Math.floor(Math.min(maxW, maxH * aspect, 620)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);

  useEffect(() => {
    loadDesignFonts(shown).then(() => setFontsTick((t) => t + 1));
  }, [shown]);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    c.width = Math.round(dispW * dpr);
    c.height = Math.round(dispH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    setBounds(renderDesign(ctx, shown, dispW, dispH, lookup, { placeholders: true }));
  }, [shown, dispW, dispH, lookup, imgVersion, fontsTick]);

  function hit(fx: number, fy: number): Layer | null {
    for (let i = shown.layers.length - 1; i >= 0; i--) {
      const l = shown.layers[i];
      const b = bounds.get(l.id);
      if (b && hitsBox(b, l.rotation ?? 0, fx, fy, dispW, dispH)) return l;
    }
    return null;
  }

  function onStageDown(e: React.PointerEvent<HTMLElement>, mode: Drag["mode"] | null = null, forId: string | null = null) {
    if (readOnly) return;
    const rect = (stageBox.current?.querySelector("[data-stage]") as HTMLElement | null)?.getBoundingClientRect();
    if (!rect) return;
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    const target = forId ? shown.layers.find((l) => l.id === forId) ?? null : hit(fx, fy);
    if (!target) {
      setSelectedId(null);
      setPanMode(false);
      return;
    }
    if (target.id !== selectedId) setPanMode(false);
    setSelectedId(target.id);
    const m = mode ?? (panMode && target.type === "image" && target.id === selectedId ? "pan" : "move");
    drag.current = { mode: m, id: target.id, x: e.clientX, y: e.clientY, start: target, W: rect.width, H: rect.height };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  }

  function onStageMove(e: React.PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / d.W;
    const dy = (e.clientY - d.y) / d.H;
    const s = d.start;
    if (d.mode === "move") {
      updateLayer(d.id, { box: { ...s.box, x: s.box.x + dx, y: s.box.y + dy } }, true);
    } else if (d.mode === "resize") {
      const w = Math.max(0.04, s.box.w + dx);
      const h = s.type === "text" ? s.box.h : Math.max(0.01, s.box.h + dy);
      updateLayer(d.id, { box: { ...s.box, w, h } }, true);
    } else if (s.type === "image" && s.src) {
      const f = panFocus({ w: s.box.w * d.W, h: s.box.h * d.H }, s.src, s.zoom, s.fx, s.fy, e.clientX - d.x, e.clientY - d.y);
      updateLayer(d.id, f, true);
    }
  }

  function onStageUp(e: React.PointerEvent<HTMLElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (drag.current && draft) commit(draft);
    drag.current = null;
  }

  // Keyboard: delete, nudge, undo and redo, unless typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (!selected || readOnly) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeLayer(selected.id);
      } else if (e.key === "Escape") setSelectedId(null);
      else {
        const step = e.shiftKey ? 0.05 : 0.005;
        const m: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        const mv = m[e.key];
        if (!mv) return;
        e.preventDefault();
        updateLayer(selected.id, { box: { ...selected.box, x: selected.box.x + mv[0], y: selected.box.y + mv[1] } });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------------------------------------------------------------- layer actions
  function addLayer(l: Layer) {
    commit({ ...design, layers: [...design.layers, l] });
    setSelectedId(l.id);
  }
  function removeLayer(id: string) {
    commit({ ...design, layers: design.layers.filter((l) => l.id !== id) });
    setSelectedId(null);
  }
  function duplicateLayer(id: string) {
    const l = design.layers.find((x) => x.id === id);
    if (!l) return;
    const copy = { ...structuredClone(l), id: layerId(l.type[0]), box: { ...l.box, x: l.box.x + 0.03, y: l.box.y + 0.03 } } as Layer;
    const i = design.layers.indexOf(l);
    commit({ ...design, layers: [...design.layers.slice(0, i + 1), copy, ...design.layers.slice(i + 1)] });
    setSelectedId(copy.id);
  }
  function moveLayer(id: string, by: number) {
    const i = design.layers.findIndex((l) => l.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= design.layers.length) return;
    const layers = [...design.layers];
    [layers[i], layers[j]] = [layers[j], layers[i]];
    commit({ ...design, layers });
  }

  function alignToSlide(l: Layer, key: AlignKey) {
    const b = bounds.get(l.id) ?? l.box;
    const my = MARGIN * aspect;
    const box = { ...l.box };
    // Text may be drawn narrower than its box (a tag), so line up what is drawn.
    const offX = b.x - l.box.x;
    if (key === "left") box.x = MARGIN - offX;
    else if (key === "right") box.x = 1 - MARGIN - b.w - offX;
    else if (key === "hcenter") box.x = (1 - b.w) / 2 - offX;
    else if (key === "top") box.y = my;
    else if (key === "bottom") box.y = 1 - my - b.h;
    else box.y = (1 - b.h) / 2;
    updateLayer(l.id, { box });
  }

  /** The theme matching the background, for new text and tags. */
  const theme =
    THEMES.find((t) => t.background === design.background.toUpperCase()) ??
    (contrastText(design.background) === "#FFFFFF" ? THEMES[0] : THEMES[1]);

  // ---------------------------------------------------------------- photos
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(rebuild ? "ai" : initial ? "photos" : "layouts");
  const upload = useRef<HTMLInputElement>(null);

  /** Copies a photo into this post's design assets and returns it ready to draw. */
  async function asset(body: { photoId: string } | { mediaId: string } | { path: string }): Promise<{ src: ImageSrc; url: string | null } | null> {
    const res = await postJson(`/api/instagram/posts/${post.id}/design/assets`, body);
    const b = await readJson(res);
    if (!res?.ok) {
      setError(String(b.error ?? "Couldn't use that photo."));
      return null;
    }
    const got = { src: b.src as ImageSrc, url: (b.url as string | null) ?? null };
    if (got.url) urls.current[got.src.path] = got.url;
    return got;
  }

  function place(src: ImageSrc) {
    const target =
      (selected?.type === "image" ? selected : null) ?? imageLayers(design).find((l) => !l.src) ?? null;
    if (target) {
      commit({ ...design, layers: design.layers.map((l) => (l.id === target.id ? { ...l, src, fx: 0.5, fy: 0.5, zoom: 1 } : l)) });
      setSelectedId(target.id);
    } else {
      // No frame to fill: a new full-bleed photo behind everything else.
      const l = imageLayer({ x: 0, y: 0, w: 1, h: 1 }, { src });
      commit({ ...design, layers: [l, ...design.layers] });
      setSelectedId(l.id);
    }
  }

  async function pickPhoto(p: DesignPhoto) {
    setBusy(`photo:${p.id}`);
    setError(null);
    const got = await asset(p.kind === "media" ? { mediaId: p.id } : { photoId: p.id });
    setBusy(null);
    if (got) place(got.src);
  }

  async function uploadAsset(files: FileList | null) {
    const file = files?.[0];
    if (upload.current) upload.current.value = "";
    if (!file) return;
    setBusy("upload");
    setError(null);
    try {
      const res = await postJson(`/api/instagram/posts/${post.id}/design/upload-url`, { kind: "asset", type: file.type, size: file.size });
      const b = await readJson(res);
      if (!res?.ok) return setError(String(b.error ?? "Couldn't start the upload."));
      const put = await createClient().storage.from(INSTAGRAM_BUCKET).uploadToSignedUrl(String(b.path), String(b.token), await file.arrayBuffer(), { contentType: file.type });
      if (put.error) return setError(`${file.name} couldn't be uploaded.`);
      const got = await asset({ path: String(b.path) });
      if (got) place(got.src);
    } finally {
      setBusy(null);
    }
  }

  // ---------------------------------------------------------------- AI photo in the same look
  const [genItem, setGenItem] = useState(post.itemId ?? items[0]?.id ?? "");
  const [subject, setSubject] = useState("");
  const [genNote, setGenNote] = useState<string | null>(null);
  const targetFrame = (selected?.type === "image" ? selected : null) ?? imageLayers(design).find((l) => !l.src) ?? imageLayers(design)[0] ?? null;
  const frameAspect = targetFrame ? (targetFrame.box.w * out.width) / (targetFrame.box.h * out.height) : aspect;

  async function generate() {
    if (!genItem || subject.trim().length < 3) return;
    setBusy("generate");
    setError(null);
    setGenNote("Starting…");
    try {
      const res = await postJson(`/api/items/${genItem}/photos/generate`, {
        prompt: stylePrompt(subject, design.photoStyle),
        aspectRatio: generatorAspect(frameAspect),
        caption: subject.trim().slice(0, 300),
        tag: "Look and feel",
      });
      let b = await readJson(res);
      if (!res?.ok) return setError(String(b.error ?? "Couldn't start the photo."));
      let photo = b.photo as { id: string; status: string; error: string | null };
      const until = Date.now() + 10 * 60_000;
      while (photo.status === "generating" && Date.now() < until) {
        setGenNote("Making the photo. This usually takes under a minute…");
        await sleep(3000);
        const r = await fetch(`/api/items/${genItem}/photos/${photo.id}/status`, { cache: "no-store" }).catch(() => null);
        b = await readJson(r);
        if (!r?.ok) return setError(String(b.error ?? "Couldn't check on the photo."));
        photo = b.photo as typeof photo;
      }
      if (photo.status !== "ready") return setError(photo.error ?? "The photo wasn't made. Try a different description.");
      const got = await asset({ photoId: photo.id });
      if (got) {
        place(got.src);
        toast.success("New photo added. It's also saved in the item's reference photos.");
      }
    } finally {
      setBusy(null);
      setGenNote(null);
    }
  }

  // ---------------------------------------------------------------- AI design
  const [aiBrief, setAiBrief] = useState(() => (rebuild ? "" : (initial?.layers.find((l): l is TextLayer => l.type === "text" && l.role === "headline")?.text ?? "")));
  const [aiPhotos, setAiPhotos] = useState(() => Math.min(4, imageLayers(design).length || (rebuild ? 0 : 1)));
  const [aiOptions, setAiOptions] = useState<AiDesignOption[]>([]);
  const [aiPicked, setAiPicked] = useState<number | null>(null);

  async function designWithAi(rebuildIt = false) {
    setBusy("ai");
    setError(null);
    setAiPicked(null);
    try {
      const res = await postJson(`/api/instagram/posts/${post.id}/design/ai`, {
        brief: aiBrief.trim(),
        photos: aiPhotos,
        rebuildMediaId: rebuildIt && rebuild ? rebuild.mediaId : null,
        currentText: design.layers.filter((l): l is TextLayer => l.type === "text").map((l) => l.text).slice(0, 12),
      });
      const b = await readJson(res);
      if (!res?.ok) return setError(String(b.error ?? "The AI couldn't design the slide."));
      setAiOptions((b.options as AiDesignOption[]) ?? []);
    } finally {
      setBusy(null);
    }
  }

  // Rebuilding a flat slide: start reading it straight away.
  const rebuildStarted = useRef(false);
  useEffect(() => {
    if (!rebuild || rebuildStarted.current || readOnly) return;
    rebuildStarted.current = true;
    void designWithAi(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  /** An AI option with this slide's photos in its frames, as it would look if picked. */
  const aiPreviews = useMemo(() => aiOptions.map((o) => applyLayout(design, o.design, { text: false })), [aiOptions, design]);

  function pickAiOption(i: number) {
    const next = { ...aiPreviews[i], photoStyle: design.photoStyle };
    commit(next);
    setSelectedId(null);
    setAiPicked(i);
    const prompt = aiOptions[i]?.photoPrompt;
    if (prompt && imageLayers(next).some((l) => !l.src)) setSubject(prompt);
  }

  // ---------------------------------------------------------------- saving
  async function saveSlide(d: Design, replace: string | null): Promise<string | null> {
    if (!(await imagesReady(d))) {
      setError("A photo in the design couldn't be loaded. Reload the page and try again.");
      return null;
    }
    let blob: Blob;
    try {
      blob = await renderJpeg(d, out.width, out.height, lookup);
    } catch {
      setError("The slide couldn't be drawn. If a photo came from another site, upload it instead.");
      return null;
    }
    const res = await postJson(`/api/instagram/posts/${post.id}/design/upload-url`, { kind: "slide", type: "image/jpeg", size: blob.size });
    const b = await readJson(res);
    if (!res?.ok) {
      setError(String(b.error ?? "Couldn't start the upload."));
      return null;
    }
    const put = await createClient().storage.from(INSTAGRAM_BUCKET).uploadToSignedUrl(String(b.path), String(b.token), await blob.arrayBuffer(), { contentType: "image/jpeg" });
    if (put.error) {
      setError("The slide couldn't be uploaded. Please try again.");
      return null;
    }
    const saved = await postJson(`/api/instagram/posts/${post.id}/design`, { path: b.path, design: d, mediaId: replace });
    const sb = await readJson(saved);
    if (!saved?.ok) {
      setError(String(sb.error ?? "Couldn't save the slide."));
      return null;
    }
    return String(sb.mediaId);
  }

  async function save(asNew = false) {
    setBusy(asNew ? "save-new" : "save");
    setError(null);
    try {
      const id = await saveSlide(design, asNew ? null : mediaId);
      if (!id) return;
      setMediaId(id);
      setSavedOnce(JSON.stringify(design));
      toast.success(asNew || !mediaId ? "Added to the post" : "Slide updated");
      router.replace(`/instagram/${post.id}/design?media=${id}`, { scroll: false });
    } finally {
      setBusy(null);
    }
  }

  async function download() {
    setBusy("download");
    try {
      if (!(await imagesReady(design))) return setError("A photo in the design couldn't be loaded.");
      const blob = await renderJpeg(design, out.width, out.height, lookup);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `htg-slide-${out.width}x${out.height}.jpg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch {
      setError("The slide couldn't be drawn.");
    } finally {
      setBusy(null);
    }
  }

  // Same look, more slides.
  const [moreOpen, setMoreOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const frames = Math.max(1, imageLayers(design).length);
  const slotsLeft = MAX_CAROUSEL - post.mediaCount - (mediaId ? 0 : 1);
  const allPhotos = useMemo(() => [...postPhotos, ...refs], [postPhotos, refs]);
  const pickKey = (p: DesignPhoto) => `${p.kind}:${p.id}`;

  async function makeMore() {
    const chosen = picked.map((k) => allPhotos.find((p) => pickKey(p) === k)).filter((p): p is DesignPhoto => Boolean(p));
    const groups = groupPhotos(chosen, frames).slice(0, Math.max(0, slotsLeft));
    if (!groups.length) return;
    setBusy("more");
    setError(null);
    try {
      // Save this slide first, so the new ones follow it.
      if (!mediaId || dirty) {
        setProgress("Saving this slide…");
        const id = await saveSlide(design, mediaId);
        if (!id) return;
        setMediaId(id);
        setSavedOnce(JSON.stringify(design));
      }
      const srcGroups: ImageSrc[][] = [];
      for (const [gi, g] of groups.entries()) {
        setProgress(`Preparing photos for slide ${gi + 1} of ${groups.length}…`);
        const srcs: ImageSrc[] = [];
        for (const p of g) {
          const got = await asset(p.kind === "media" ? { mediaId: p.id } : { photoId: p.id });
          if (!got) return;
          srcs.push(got.src);
        }
        srcGroups.push(srcs);
      }
      const designs = variations(design, srcGroups);
      for (const [i, d] of designs.entries()) {
        setProgress(`Making slide ${i + 1} of ${designs.length}…`);
        if (!(await saveSlide(d, null))) return;
      }
      toast.success(`${designs.length} more slide${designs.length === 1 ? "" : "s"} added in the same look`);
      setMoreOpen(false);
      setPicked([]);
      router.push(`/instagram/${post.id}`);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  // Templates.
  const [tplOpen, setTplOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  const [tplKeep, setTplKeep] = useState(false);
  async function saveTemplate() {
    setBusy("template");
    setError(null);
    try {
      const res = await postJson(`/api/instagram/posts/${post.id}/design/templates`, { name: tplName, design, keepPhotos: tplKeep });
      const b = await readJson(res);
      if (!res?.ok) return setError(String(b.error ?? "Couldn't save the template."));
      Object.assign(urls.current, (b.urls as Record<string, string>) ?? {});
      setTemplates((t) => [b.template as TemplateView, ...t]);
      setTplOpen(false);
      setTplName("");
      toast.success("Template saved. Find it under Templates in any post.");
    } finally {
      setBusy(null);
    }
  }
  async function deleteTemplate(id: string) {
    const res = await fetch(`/api/instagram/templates/${id}`, { method: "DELETE" }).catch(() => null);
    const b = await readJson(res);
    if (!res?.ok) return setError(String(b.error ?? "Couldn't delete the template."));
    setTemplates((t) => t.filter((x) => x.id !== id));
  }

  // ---------------------------------------------------------------- render
  const selBox = selected ? bounds.get(selected.id) : null;
  const pct = (n: number) => `${(n * 100).toFixed(3)}%`;
  const layoutThumbs = useMemo(() => LAYOUTS.map((l) => ({ key: l.key, name: l.name, design: l.build() })), []);
  const softPhoto =
    selected?.type === "image" && selected.src
      ? effectivePixels(selected.box.w * out.width, selected.src, selected.box.h * out.height, selected.zoom) < selected.box.w * out.width * 0.7
      : false;
  const disabled = readOnly || busy !== null;

  const photoGrid = (list: DesignPhoto[], testId: string) => (
    <ul className="grid grid-cols-3 gap-2" data-testid={testId}>
      {list.map((p) => (
        <li key={pickKey(p)}>
          <button
            type="button"
            className="group relative block aspect-square w-full overflow-hidden rounded-sm border border-line disabled:opacity-60"
            onClick={() => pickPhoto(p)}
            disabled={disabled}
            aria-label={`Use ${p.label}`}
            title={p.label}
            data-testid="design-photo"
          >
            <img src={p.url} alt="" className="h-full w-full object-cover" />
            {busy === `photo:${p.id}` ? <span className="absolute inset-0 grid place-items-center bg-scrim text-[0.75rem]">Adding…</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-4" data-testid="designer">
      {readOnly ? (
        <Banner tone="info" role="status">
          This post is {post.status === "published" ? "already on Instagram" : "being published"}, so its slides can&apos;t change. You can still download this design.
        </Banner>
      ) : null}
      {error ? (
        <Banner tone="error" role="alert">
          <span data-testid="designer-error">{error}</span>
        </Banner>
      ) : null}
      {imgErrors.length ? (
        <Banner tone="warn" role="status">
          {imgErrors.length === 1 ? "A photo" : `${imgErrors.length} photos`} in this design couldn&apos;t be loaded. Reload the page, or replace {imgErrors.length === 1 ? "it" : "them"}.
        </Banner>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)_280px] xl:grid-cols-[320px_minmax(0,1fr)_300px]">
        {/* ------------------------------------------------ left: add things */}
        <aside className="card min-w-0 p-4 lg:max-h-[calc(100vh-160px)] lg:overflow-y-auto" aria-label="Add to the slide">
          <div className="chip-rail mb-4 flex gap-1 overflow-x-auto" role="tablist" aria-label="Designer panels">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                className={`seg-item shrink-0 ${tab === t.key ? "is-on" : ""}`}
                onClick={() => setTab(t.key)}
                data-testid={`design-tab-${t.key}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "layouts" ? (
            <div>
              <p className="hint -mt-1 mb-3">Pick a layout. Your photos and words move over to it.</p>
              <ul className="grid grid-cols-2 gap-3" data-testid="design-layouts">
                {layoutThumbs.map((l) => (
                  <li key={l.key}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        commit(applyLayout(design, layoutByKey(l.key)!.build()));
                        setSelectedId(null);
                      }}
                      className={`block w-full rounded-sm border p-1.5 text-left ${design.layout === l.key ? "border-brand-hi" : "border-line hover:border-line-bright"}`}
                      data-testid={`layout-${l.key}`}
                    >
                      <DesignThumb design={l.design} ratio={post.ratio} lookup={lookup} version={imgVersion} />
                      <span className="mt-1.5 block text-[0.75rem] text-fg-2">{l.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {tab === "ai" ? (
            <div className="space-y-4" data-testid="design-ai-panel">
              {rebuild ? (
                <div className="well space-y-2 p-3" data-testid="design-rebuild">
                  <p className="text-[0.8125rem] font-semibold">Rebuilding slide {rebuild.number}</p>
                  <img src={rebuild.url} alt={`Slide ${rebuild.number} as it is now`} className="w-full rounded-sm border border-line" />
                  <p className="hint">
                    The AI reads its words and layout and sets them in the website fonts as text you can edit. Its photo becomes an empty frame: pick a clean photo, or make one with the suggested description. Saving replaces the original slide.
                  </p>
                  <button type="button" className="btn-secondary btn-sm w-full" disabled={disabled} onClick={() => designWithAi(true)} data-testid="ai-rebuild">
                    <SparkIcon size={15} />
                    {busy === "ai" ? "Reading the slide…" : "Read it again"}
                  </button>
                </div>
              ) : null}
              <div className="space-y-2">
                <label className="block">
                  <span className="label">{rebuild ? "Anything to change? (optional)" : "What is this slide about?"}</span>
                  <textarea
                    className="field min-h-20"
                    value={aiBrief}
                    onChange={(e) => setAiBrief(e.target.value)}
                    maxLength={800}
                    placeholder={rebuild ? "Make the headline shorter" : "Pre-orders open for the high-toe wedges, ships in January"}
                    data-testid="ai-brief"
                  />
                </label>
                {!rebuild ? (
                  <label className="block">
                    <span className="label">Photos on the slide</span>
                    <select className="field" value={aiPhotos} onChange={(e) => setAiPhotos(Number(e.target.value))} data-testid="ai-photos">
                      <option value={0}>None, just text</option>
                      <option value={1}>One photo</option>
                      <option value={2}>Two photos</option>
                      <option value={4}>Four photos</option>
                    </select>
                  </label>
                ) : null}
                <button
                  type="button"
                  className="btn-primary btn-sm w-full"
                  disabled={disabled || (!rebuild && aiBrief.trim().length < 3)}
                  onClick={() => designWithAi(Boolean(rebuild))}
                  data-testid="ai-design"
                >
                  <SparkIcon size={15} />
                  {busy === "ai" ? "Designing 3 options…" : aiOptions.length ? "Design 3 more" : "Design 3 options"}
                </button>
                <p className="hint">Uses the website fonts and colours and the brand vision. Counts towards the monthly AI budget. Nothing changes until you pick one, and you can undo.</p>
              </div>
              {aiOptions.length ? (
                <ul className="grid grid-cols-2 gap-3" data-testid="ai-options">
                  {aiOptions.map((o, i) => (
                    <li key={`${o.name}-${i}`} className={i === 2 && aiOptions.length === 3 ? "col-span-2 mx-auto w-1/2" : ""}>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => pickAiOption(i)}
                        className={`block w-full rounded-sm border p-1.5 text-left ${aiPicked === i ? "border-brand-hi ring-1 ring-brand-hi" : "border-line hover:border-line-bright"}`}
                        title={o.why}
                        data-testid="ai-option"
                      >
                        <DesignThumb design={aiPreviews[i]} ratio={post.ratio} lookup={lookup} version={imgVersion} />
                        <span className="mt-1.5 block truncate text-[0.75rem] font-semibold text-fg">{o.name}</span>
                        {o.why ? <span className="block text-[0.6875rem] leading-snug text-muted">{o.why}</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {aiPicked !== null && aiOptions[aiPicked]?.photoPrompt && imageLayers(design).some((l) => !l.src) ? (
                <div className="well space-y-2 p-3" data-testid="ai-photo-next">
                  <p className="text-[0.8125rem]">This design has an empty photo frame. Suggested photo:</p>
                  <p className="text-[0.8125rem] text-fg-2 italic">{aiOptions[aiPicked].photoPrompt}</p>
                  <button type="button" className="btn-secondary btn-sm w-full" onClick={() => setTab("photos")} data-testid="ai-photo-go">
                    <ImageIcon size={15} />
                    Pick or generate the photo
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "templates" ? (
            <div>
              <p className="hint -mt-1 mb-3">Looks the team saved. Start from one to keep every post on brand; your photos fill its empty frames.</p>
              <button type="button" className="btn-secondary btn-sm mb-3 w-full" disabled={disabled || setupMissing} onClick={() => setTplOpen(true)} data-testid="save-template-open">
                <PlusIcon size={15} />
                Save this design as a template
              </button>
              {templates.length === 0 ? (
                <p className="text-[0.8125rem] text-muted" data-testid="no-templates">
                  No templates yet. Design a slide you like, then save it here.
                </p>
              ) : (
                <ul className="grid grid-cols-2 gap-3" data-testid="design-templates">
                  {templates.map((t) => (
                    <li key={t.id} className="min-w-0">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          commit(applyLayout(design, t.design, { text: false }));
                          setSelectedId(null);
                        }}
                        className="block w-full rounded-sm border border-line p-1.5 text-left hover:border-line-bright"
                        data-testid="template"
                      >
                        <DesignThumb design={t.design} ratio={post.ratio} lookup={lookup} version={imgVersion} />
                        <span className="mt-1.5 block truncate text-[0.75rem] text-fg-2">{t.name}</span>
                      </button>
                      <button type="button" className="btn-quiet btn-sm mt-0.5 h-7 px-1.5 text-[0.75rem]" onClick={() => deleteTemplate(t.id)} aria-label={`Delete template ${t.name}`} disabled={disabled}>
                        <TrashIcon size={13} />
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {tab === "photos" ? (
            <div className="space-y-5">
              <p className="hint -mt-1">
                {selected?.type === "image" ? "Click a photo to put it in the selected frame." : "Click a photo to fill the next empty frame."}
              </p>
              <div>
                <input ref={upload} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="design-upload" data-testid="design-upload" onChange={(e) => uploadAsset(e.target.files)} />
                <label htmlFor="design-upload" className={`btn-secondary btn-sm w-full cursor-pointer ${disabled ? "pointer-events-none opacity-50" : ""}`}>
                  <UploadIcon size={15} />
                  {busy === "upload" ? "Uploading…" : "Upload a photo or logo"}
                </label>
              </div>

              <section aria-labelledby="ai-h" className="well p-3" data-testid="design-ai">
                <h3 id="ai-h" className="mb-1 flex items-center gap-1.5 text-[0.8125rem] font-semibold">
                  <SparkIcon size={15} />
                  New photo in this look
                </h3>
                {!imagesConfigured ? (
                  <p className="text-[0.8125rem] text-muted">The image generator isn&apos;t connected yet (Settings).</p>
                ) : !items.length ? (
                  <p className="text-[0.8125rem] text-muted">Create a marketing item first: generated photos are kept in its reference photos.</p>
                ) : (
                  <div className="space-y-2">
                    <label className="block">
                      <span className="label">What should it show?</span>
                      <textarea className="field min-h-16" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="A wedge resting on wet turf beside the ball" maxLength={400} data-testid="ai-subject" />
                    </label>
                    <details>
                      <summary className="cursor-pointer text-[0.75rem] text-fg-2">Style (kept with this design and its templates)</summary>
                      <textarea
                        className="field mt-1 min-h-20 text-[0.8125rem]"
                        value={design.photoStyle}
                        maxLength={600}
                        onChange={(e) => setDraft({ ...design, photoStyle: e.target.value })}
                        onBlur={() => draft && commit(draft)}
                        data-testid="ai-style"
                      />
                    </details>
                    <label className="block">
                      <span className="label">Save it to</span>
                      <select className="field" value={genItem} onChange={(e) => setGenItem(e.target.value)}>
                        {items.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="btn-primary btn-sm w-full" disabled={disabled || subject.trim().length < 3 || !genItem} onClick={generate} data-testid="ai-generate">
                      {busy === "generate" ? "Generating…" : "Generate photo"}
                    </button>
                    {genNote ? <p className="hint" aria-live="polite">{genNote}</p> : <p className="hint">Counts towards the monthly AI budget. Shaped for the {targetFrame ? "selected" : ""} frame.</p>}
                  </div>
                )}
              </section>

              {postPhotos.length ? (
                <div>
                  <p className="eyebrow mb-2">This post</p>
                  {photoGrid(postPhotos, "design-post-photos")}
                </div>
              ) : null}
              <div>
                <p className="eyebrow mb-2">Reference photos</p>
                {refs.length ? photoGrid(refs, "design-ref-photos") : <p className="text-[0.8125rem] text-muted">Reference photos added to marketing items show up here.</p>}
              </div>
            </div>
          ) : null}

          {tab === "text" ? (
            <div className="space-y-2" data-testid="design-text-presets">
              <p className="hint -mt-1 mb-2">Add text, then type in the panel on the right.</p>
              {(
                [
                  ["Headline", () => textLayer({ text: "Add a headline", role: "headline", ...WEBSITE_HEADLINE, size: 0.09, color: theme.heading, box: { x: 0.08, y: 0.4, w: 0.84 } })],
                  ["Subheading", () => textLayer({ text: "Add a subheading", role: "sub", ...WEBSITE_BODY, weight: 500, size: 0.04, color: theme.text, box: { x: 0.08, y: 0.58, w: 0.84 } })],
                  ["Body text", () => textLayer({ text: "Add a line of text", role: "body", ...WEBSITE_BODY, size: 0.032, color: theme.text, box: { x: 0.08, y: 0.66, w: 0.84 } })],
                  ["Tag", () => textLayer({ text: "New", role: "tag", ...WEBSITE_LABEL, size: 0.022, color: "#FFFFFF", pill: { color: "#BC133E", outline: false, radius: 0.15, pad: 1 }, box: { x: 0.08, y: 0.08, w: 0.5 } })],
                  ["Small label", () => textLayer({ text: "Designed by Harry Taylor", role: "body", ...WEBSITE_LABEL, size: 0.022, color: theme.accent, box: { x: 0.08, y: 0.08, w: 0.84 } })],
                  ["Big condensed", () => textLayer({ text: "FIND YOUR FIT", role: "headline", font: "condensed", weight: 700, size: 0.12, uppercase: true, lineHeight: 0.95, color: theme.heading, box: { x: 0.08, y: 0.3, w: 0.84 } })],
                  ["Serif headline", () => textLayer({ text: "Find your fit.", role: "headline", font: "serif", weight: 600, size: 0.085, lineHeight: 1.04, tracking: -0.01, color: theme.heading, box: { x: 0.08, y: 0.3, w: 0.84 } })],
                  ["Brand footer", () => textLayer({ text: "HARRY TAYLOR GOLF", role: "footer", ...WEBSITE_LABEL, weight: 600, size: 0.02, tracking: 0.18, color: theme.heading, box: { x: 0.08, y: 0.92, w: 0.84 } })],
                ] as [string, () => TextLayer][]
              ).map(([label, make]) => (
                <button key={label} type="button" className="btn-secondary btn-sm w-full justify-start" disabled={disabled} onClick={() => addLayer(make())} data-testid={`add-text-${label.toLowerCase().replace(/\s+/g, "-")}`}>
                  <PlusIcon size={14} />
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          {tab === "brand" ? (
            <div className="space-y-4">
              <Swatches label="Background" value={design.background} onChange={(hex) => commit({ ...design, background: hex })} testId="background-colors" />
              <div className="space-y-2">
                <span className="label">Add a shape</span>
                {(
                  [
                    ["Colour block", () => shapeLayer({ x: 0, y: 0.7, w: 1, h: 0.3 }, { color: design.background, opacity: 0.95 })],
                    ["Fade from the bottom", () => shapeLayer({ x: 0, y: 0.45, w: 1, h: 0.55 }, { kind: "fade-up", color: design.background, opacity: 0.9 })],
                    ["Fade from the top", () => shapeLayer({ x: 0, y: 0, w: 1, h: 0.5 }, { kind: "fade-down", color: design.background, opacity: 0.85 })],
                    ["Red rule", () => shapeLayer({ x: 0.08, y: 0.86, w: 0.84, h: 0.003 }, { kind: "line", color: "#BC133E", opacity: 1 })],
                    ["Panel", () => shapeLayer({ x: 0.08, y: 0.6, w: 0.84, h: 0.3 }, { color: "#F4F2EE", opacity: 0.96, radius: 0.004 })],
                    ["Circle", () => shapeLayer({ x: 0.35, y: 0.35, w: 0.3, h: 0.3 * aspect }, { kind: "ellipse", color: "#BC133E", opacity: 1 })],
                    ["Outline box", () => shapeLayer({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 }, { color: "#FFFFFF", opacity: 0, stroke: { color: "#FFFFFF", width: 0.003 } })],
                    ["Empty photo frame", () => imageLayer({ x: 0.15, y: 0.15, w: 0.7, h: 0.5 }, { radius: 0.004 })],
                  ] as [string, () => Layer][]
                ).map(([label, make]) => (
                  <button key={label} type="button" className="btn-secondary btn-sm w-full justify-start" disabled={disabled} onClick={() => addLayer(make())}>
                    <PlusIcon size={14} />
                    {label}
                  </button>
                ))}
              </div>
              <div>
                <span className="label">Brand fonts</span>
                <ul className="space-y-1.5 text-[1rem]">
                  {FONT_KEYS.map((k) => (
                    <li key={k} style={{ fontFamily: DESIGN_FONTS[k].family }}>
                      {DESIGN_FONTS[k].label}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </aside>

        {/* ------------------------------------------------ centre: the slide */}
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip" data-tone="neutral">
              {RATIO_LABEL[post.ratio]} · {out.width} × {out.height}
            </span>
            {dirty && !readOnly ? (
              <span className="text-[0.8125rem] text-warn" data-testid="design-unsaved">
                Not saved to the post yet
              </span>
            ) : mediaId ? (
              <span className="flex items-center gap-1 text-[0.8125rem] text-good" data-testid="design-saved">
                <CheckIcon size={14} /> Saved in the post
              </span>
            ) : null}
            <span className="ml-auto flex gap-1">
              <button type="button" className="btn-quiet btn-sm" onClick={undo} disabled={history.index === 0} aria-label="Undo" title="Undo (Ctrl+Z)">
                Undo
              </button>
              <button type="button" className="btn-quiet btn-sm" onClick={redo} disabled={history.index >= history.stack.length - 1} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
                Redo
              </button>
            </span>
          </div>

          <div ref={stageBox} className="well flex justify-center p-3 sm:p-5">
            <div
              data-stage
              className="relative touch-none select-none"
              style={{ width: dispW, height: dispH }}
              onPointerDown={(e) => onStageDown(e)}
              onPointerMove={onStageMove}
              onPointerUp={onStageUp}
              onPointerCancel={onStageUp}
              onDoubleClick={() => selected?.type === "image" && selected.src && setPanMode(true)}
              data-testid="design-stage"
            >
              <canvas ref={canvas} className="block h-full w-full shadow-panel" style={{ width: dispW, height: dispH }} aria-label="Slide preview" role="img" data-testid="design-canvas" />
              {selBox && selected ? (
                <div
                  className={`pointer-events-none absolute border-2 ${panMode ? "border-dashed border-warn" : "border-brand-hi"}`}
                  style={{ left: pct(selBox.x), top: pct(selBox.y), width: pct(selBox.w), height: pct(Math.max(selBox.h, 0.02)), transform: selected.rotation ? `rotate(${selected.rotation}deg)` : undefined }}
                  data-testid="design-selection"
                >
                  {!readOnly && !panMode ? (
                    <span
                      className="pointer-events-auto absolute -right-2 -bottom-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-brand-hi bg-fg"
                      onPointerDown={(e) => onStageDown(e, "resize", selected.id)}
                      onPointerMove={onStageMove}
                      onPointerUp={onStageUp}
                      aria-hidden
                      data-testid="design-resize"
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
          <p className="hint text-center">
            Click to select, drag to move, the corner dot to resize. Double-click a photo to move it inside its frame. Arrow keys nudge, Delete removes.
          </p>

          <div className="card flex flex-wrap items-center gap-2 p-3" data-testid="design-actions">
            <button type="button" className="btn-primary" disabled={disabled || setupMissing} onClick={() => save(false)} data-testid="design-save">
              {busy === "save" ? "Saving…" : rebuild && mediaId === rebuild.mediaId && !savedOnce ? "Replace the original slide" : mediaId ? "Update slide" : "Add to post"}
            </button>
            {mediaId ? (
              <button type="button" className="btn-secondary" disabled={disabled || setupMissing || post.mediaCount >= MAX_CAROUSEL} onClick={() => save(true)} data-testid="design-save-new">
                <CopyIcon size={15} />
                {busy === "save-new" ? "Saving…" : "Save as a new slide"}
              </button>
            ) : null}
            <button
              type="button"
              className="btn-secondary"
              disabled={disabled || setupMissing || slotsLeft <= 0 || imageLayers(design).length === 0}
              onClick={() => setMoreOpen(true)}
              title={imageLayers(design).length === 0 ? "This layout has no photo frames" : undefined}
              data-testid="design-more-open"
            >
              <ImageIcon size={15} />
              Same look, more slides…
            </button>
            <button type="button" className="btn-ghost" disabled={busy !== null} onClick={download} data-testid="design-download">
              <DownloadIcon size={15} />
              {busy === "download" ? "Preparing…" : "Download JPEG"}
            </button>
            <Link href={`/instagram/${post.id}`} className="btn-quiet ml-auto">
              Back to post
            </Link>
          </div>
        </div>

        {/* ------------------------------------------------ right: the selected layer */}
        <aside className="card min-w-0 space-y-4 p-4 lg:max-h-[calc(100vh-160px)] lg:overflow-y-auto" aria-label="Selected element" data-testid="design-inspector">
          {!selected ? (
            <>
              <p className="panel-title">Slide</p>
              <Swatches label="Background" value={design.background} onChange={(hex) => commit({ ...design, background: hex })} testId="slide-background" />
              <div>
                <span className="label">Colour theme</span>
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Colour themes" data-testid="design-themes">
                  {THEMES.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => commit(applyTheme(design, t.key))}
                      className={`flex h-12 flex-col items-start justify-between rounded-sm border px-1.5 py-1 text-left ${design.background.toUpperCase() === t.background ? "border-brand-hi ring-1 ring-brand-hi" : "border-line-strong"}`}
                      style={{ background: t.background }}
                      title={`${t.name} theme: recolours the background, text and accents`}
                      data-testid={`theme-${t.key}`}
                    >
                      <span className="h-1 w-5 rounded-full" style={{ background: t.accent }} aria-hidden />
                      <span className="text-[0.6875rem] font-semibold" style={{ color: t.heading }}>
                        {t.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <button type="button" className="btn-secondary btn-sm w-full" disabled={disabled} onClick={() => commit(applyWebsiteType(design))} data-testid="design-website-type">
                Use the website fonts on all text
              </button>
              <p className="hint">Select something on the slide to change it.</p>
              <div>
                <span className="label">Layers (top first)</span>
                <ul className="space-y-1" data-testid="design-layers">
                  {[...design.layers].reverse().map((l) => (
                    <li key={l.id}>
                      <button type="button" className="btn-quiet btn-sm w-full justify-start truncate" onClick={() => setSelectedId(l.id)}>
                        {l.type === "text" ? `Text: ${l.text.slice(0, 28) || "(empty)"}` : l.type === "image" ? (l.src ? "Photo" : "Empty photo frame") : `Shape: ${SHAPE_NAMES[l.kind]}`}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <button type="button" className="link-arrow mb-0.5 text-[0.75rem]" onClick={() => setSelectedId(null)} data-testid="layer-deselect">
                    ‹ Slide, colour themes and layers
                  </button>
                  <p className="panel-title">{selected.type === "text" ? "Text" : selected.type === "image" ? "Photo" : "Shape"}</p>
                </div>
                <div className="flex gap-0.5">
                  <button type="button" className="btn-quiet h-8 w-8 px-0" aria-label="Bring forward" title="Bring forward" disabled={disabled} onClick={() => moveLayer(selected.id, 1)}>
                    <ArrowUpIcon size={15} />
                  </button>
                  <button type="button" className="btn-quiet h-8 w-8 px-0" aria-label="Send backward" title="Send backward" disabled={disabled} onClick={() => moveLayer(selected.id, -1)}>
                    <ArrowDownIcon size={15} />
                  </button>
                  <button type="button" className="btn-quiet h-8 w-8 px-0" aria-label="Duplicate" title="Duplicate" disabled={disabled} onClick={() => duplicateLayer(selected.id)}>
                    <CopyIcon size={15} />
                  </button>
                  <button type="button" className="btn-quiet h-8 w-8 px-0" aria-label="Delete" title="Delete" disabled={disabled} onClick={() => removeLayer(selected.id)} data-testid="layer-delete">
                    <TrashIcon size={15} />
                  </button>
                </div>
              </div>

              {selected.type === "text" ? (
                <fieldset disabled={disabled} className="space-y-3">
                  <label className="block">
                    <span className="label">Words</span>
                    <textarea
                      className="field min-h-20"
                      value={selected.text}
                      onChange={(e) => updateLayer(selected.id, { text: e.target.value }, true)}
                      onBlur={() => draft && commit(draft)}
                      maxLength={600}
                      data-testid="text-input"
                    />
                  </label>
                  <label className="block">
                    <span className="label">Font</span>
                    <select
                      className="field"
                      value={selected.font}
                      onChange={(e) => {
                        const font = e.target.value as FontKey;
                        updateLayer(selected.id, { font, weight: clampWeight(font, selected.weight) });
                      }}
                      style={{ fontFamily: DESIGN_FONTS[selected.font].family }}
                      data-testid="text-font"
                    >
                      <optgroup label="harrytaylorgolf.com">
                        {FONT_KEYS.filter((k) => DESIGN_FONTS[k].website).map((k) => (
                          <option key={k} value={k}>
                            {DESIGN_FONTS[k].label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Other">
                        {FONT_KEYS.filter((k) => !DESIGN_FONTS[k].website).map((k) => (
                          <option key={k} value={k}>
                            {DESIGN_FONTS[k].label}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </label>
                  <button type="button" className="btn-quiet btn-sm -mt-1 h-7 px-1.5 text-[0.75rem]" onClick={() => updateLayer(selected.id, websiteStyleFor(selected))} data-testid="text-website-style">
                    Match the website style for a {ROLE_NAMES[selected.role]}
                  </button>
                  <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] items-end gap-2">
                    <Slider label="Size" value={selected.size} min={0.012} max={0.3} step={0.001} format={(v) => `${Math.round(v * out.width)} px`} onChange={(v) => updateLayer(selected.id, { size: v }, true)} testId="text-size" />
                    <NumberInput label="Size" value={Math.round(selected.size * out.width)} min={12} max={400} unit="px" onChange={(v) => updateLayer(selected.id, { size: v / out.width })} testId="text-size-px" />
                  </div>
                  <Slider
                    label="Weight"
                    value={selected.weight}
                    min={DESIGN_FONTS[selected.font].weights[0]}
                    max={DESIGN_FONTS[selected.font].weights[1]}
                    step={50}
                    format={weightName}
                    onChange={(v) => updateLayer(selected.id, { weight: v }, true)}
                    testId="text-weight"
                  />
                  <Swatches label="Colour" value={selected.color} onChange={(hex) => updateLayer(selected.id, { color: hex })} testId="text-colors" />
                  <div className="seg w-full" role="radiogroup" aria-label="Alignment">
                    {(["left", "center", "right"] as const).map((a) => (
                      <button key={a} type="button" role="radio" aria-checked={selected.align === a} className="seg-item flex-1 capitalize" onClick={() => updateLayer(selected.id, { align: a })}>
                        {a === "center" ? "Centre" : a}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    <Toggle label="Capitals" checked={selected.uppercase} onChange={(v) => updateLayer(selected.id, { uppercase: v })} testId="text-uppercase" />
                    <Toggle label="Italic" checked={selected.italic} onChange={(v) => updateLayer(selected.id, { italic: v })} />
                    <Toggle label="Underline" checked={selected.underline} onChange={(v) => updateLayer(selected.id, { underline: v })} testId="text-underline" />
                  </div>
                  <Slider label="Letter spacing" value={selected.tracking} min={-0.08} max={0.4} step={0.005} format={(v) => `${v.toFixed(3)} em`} onChange={(v) => updateLayer(selected.id, { tracking: v }, true)} testId="text-tracking" />
                  <Slider label="Line spacing" value={selected.lineHeight} min={0.85} max={2} step={0.01} format={(v) => v.toFixed(2)} onChange={(v) => updateLayer(selected.id, { lineHeight: v }, true)} />

                  <Section title="Tag behind the text" open={Boolean(selected.pill)} testId="text-tag-section">
                    <Toggle label="Show a tag" checked={Boolean(selected.pill)} onChange={(v) => updateLayer(selected.id, { pill: v ? { color: theme.accent, outline: false, radius: 0.15, pad: 1 } : null })} testId="text-pill" />
                    {selected.pill ? (
                      <>
                        <Swatches label="Tag colour" value={selected.pill.color} onChange={(hex) => updateLayer(selected.id, { pill: { ...selected.pill!, color: hex } })} />
                        <Toggle label="Filled" checked={!selected.pill.outline} onChange={(v) => updateLayer(selected.id, { pill: { ...selected.pill!, outline: !v } })} />
                        <Slider label="Roundness" value={selected.pill.radius} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateLayer(selected.id, { pill: { ...selected.pill!, radius: v } }, true)} testId="text-pill-radius" />
                        <Slider label="Padding" value={selected.pill.pad} min={0.3} max={3} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateLayer(selected.id, { pill: { ...selected.pill!, pad: v } }, true)} />
                      </>
                    ) : null}
                  </Section>
                  <Section title="Shadow" open={Boolean(selected.shadow)}>
                    <Toggle label="Drop shadow" checked={Boolean(selected.shadow)} onChange={(v) => updateLayer(selected.id, { shadow: v ? { color: "#000000", opacity: 0.45, blur: 0.012, x: 0, y: 0.004 } : null })} testId="text-shadow" />
                    {selected.shadow ? (
                      <>
                        <Swatches label="Shadow colour" value={selected.shadow.color} onChange={(hex) => updateLayer(selected.id, { shadow: { ...selected.shadow!, color: hex } })} />
                        <Slider label="Strength" value={selected.shadow.opacity} min={0} max={1} step={0.01} format={pctFmt} onChange={(v) => updateLayer(selected.id, { shadow: { ...selected.shadow!, opacity: v } }, true)} />
                        <Slider label="Softness" value={selected.shadow.blur} min={0} max={0.06} step={0.001} format={(v) => `${Math.round(v * out.width)} px`} onChange={(v) => updateLayer(selected.id, { shadow: { ...selected.shadow!, blur: v } }, true)} />
                        <Slider label="Distance down" value={selected.shadow.y} min={-0.03} max={0.03} step={0.001} format={(v) => `${Math.round(v * out.width)} px`} onChange={(v) => updateLayer(selected.id, { shadow: { ...selected.shadow!, y: v } }, true)} />
                        <Slider label="Distance right" value={selected.shadow.x} min={-0.03} max={0.03} step={0.001} format={(v) => `${Math.round(v * out.width)} px`} onChange={(v) => updateLayer(selected.id, { shadow: { ...selected.shadow!, x: v } }, true)} />
                      </>
                    ) : null}
                  </Section>
                  <Section title="Outline" open={Boolean(selected.stroke)}>
                    <Toggle label="Outline the letters" checked={Boolean(selected.stroke)} onChange={(v) => updateLayer(selected.id, { stroke: v ? { color: "#0A0A0A", width: 0.002 } : null })} testId="text-stroke" />
                    {selected.stroke ? (
                      <>
                        <Swatches label="Outline colour" value={selected.stroke.color} onChange={(hex) => updateLayer(selected.id, { stroke: { ...selected.stroke!, color: hex } })} />
                        <Slider label="Thickness" value={selected.stroke.width} min={0.0005} max={0.012} step={0.0005} format={(v) => `${(v * out.width).toFixed(1)} px`} onChange={(v) => updateLayer(selected.id, { stroke: { ...selected.stroke!, width: v } }, true)} />
                      </>
                    ) : null}
                  </Section>
                </fieldset>
              ) : null}

              {selected.type === "image" ? (
                <fieldset disabled={disabled} className="space-y-3">
                  <button type="button" className="btn-secondary btn-sm w-full" onClick={() => setTab("photos")} data-testid="image-replace">
                    <ImageIcon size={15} />
                    {selected.src ? "Replace photo" : "Choose a photo"}
                  </button>
                  {selected.src ? (
                    <>
                      <Slider label="Zoom" value={selected.zoom} min={1} max={4} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateLayer(selected.id, { zoom: v }, true)} testId="image-zoom" />
                      <button type="button" className={`btn-sm w-full ${panMode ? "btn-primary" : "btn-secondary"}`} onClick={() => setPanMode((p) => !p)} data-testid="image-pan">
                        {panMode ? "Done moving the photo" : "Move the photo inside its frame"}
                      </button>
                      <Toggle label="Flip left to right" checked={selected.flipX} onChange={(v) => updateLayer(selected.id, { flipX: v })} testId="image-flip" />
                      {softPhoto ? <p className="hint text-warn">This photo is small for its frame, so it may look soft on Instagram.</p> : null}
                    </>
                  ) : null}
                  <Section title="Adjust the photo" open testId="image-adjust">
                    <Slider label="Brightness" value={selected.adjust.brightness} min={0.3} max={1.7} step={0.01} format={pctFmt} onChange={(v) => updateLayer(selected.id, { adjust: { ...selected.adjust, brightness: v } }, true)} testId="image-brightness" />
                    <Slider label="Contrast" value={selected.adjust.contrast} min={0.3} max={1.7} step={0.01} format={pctFmt} onChange={(v) => updateLayer(selected.id, { adjust: { ...selected.adjust, contrast: v } }, true)} />
                    <Slider label="Saturation" value={selected.adjust.saturation} min={0} max={2} step={0.01} format={pctFmt} onChange={(v) => updateLayer(selected.id, { adjust: { ...selected.adjust, saturation: v } }, true)} />
                    <Slider label="Blur" value={selected.adjust.blur} min={0} max={0.03} step={0.0005} format={(v) => `${(v * out.width).toFixed(0)} px`} onChange={(v) => updateLayer(selected.id, { adjust: { ...selected.adjust, blur: v } }, true)} />
                    <div className="flex items-center justify-between gap-2">
                      <Toggle label="Black and white" checked={selected.adjust.grayscale} onChange={(v) => updateLayer(selected.id, { adjust: { ...selected.adjust, grayscale: v } })} testId="image-grayscale" />
                      <button type="button" className="btn-quiet btn-sm h-7 px-1.5 text-[0.75rem]" onClick={() => updateLayer(selected.id, { adjust: { ...NO_ADJUST } })}>
                        Reset
                      </button>
                    </div>
                  </Section>
                  <Section title="Colour wash">
                    <Swatches label="Wash colour" value={selected.tint?.color ?? design.background} onChange={(hex) => updateLayer(selected.id, { tint: { color: hex, opacity: selected.tint?.opacity || 0.3 } })} />
                    <Slider label="Wash strength" value={selected.tint?.opacity ?? 0} min={0} max={0.9} step={0.01} format={pctFmt} onChange={(v) => updateLayer(selected.id, { tint: { color: selected.tint?.color ?? design.background, opacity: v } }, true)} />
                  </Section>
                  <Section title="Corners and border">
                    <Slider label="Rounded corners" value={selected.radius} min={0} max={0.2} step={0.001} format={(v) => `${Math.round(v * out.width)} px`} onChange={(v) => updateLayer(selected.id, { radius: v }, true)} />
                    <Toggle label="Border" checked={Boolean(selected.stroke)} onChange={(v) => updateLayer(selected.id, { stroke: v ? { color: "#FFFFFF", width: 0.006 } : null })} testId="image-border" />
                    {selected.stroke ? (
                      <>
                        <Swatches label="Border colour" value={selected.stroke.color} onChange={(hex) => updateLayer(selected.id, { stroke: { ...selected.stroke!, color: hex } })} />
                        <Slider label="Border width" value={selected.stroke.width} min={0.001} max={0.04} step={0.001} format={(v) => `${Math.round(v * out.width)} px`} onChange={(v) => updateLayer(selected.id, { stroke: { ...selected.stroke!, width: v } }, true)} />
                      </>
                    ) : null}
                  </Section>
                  {selected.src ? (
                    <button type="button" className="btn-quiet btn-sm" onClick={() => updateLayer(selected.id, { src: null })}>
                      Empty this frame
                    </button>
                  ) : null}
                </fieldset>
              ) : null}

              {selected.type === "shape" ? (
                <fieldset disabled={disabled} className="space-y-3">
                  <label className="block">
                    <span className="label">Kind</span>
                    <select className="field" value={selected.kind} onChange={(e) => updateLayer(selected.id, { kind: e.target.value as ShapeLayer["kind"] })} data-testid="shape-kind">
                      {(Object.keys(SHAPE_NAMES) as ShapeLayer["kind"][]).map((k) => (
                        <option key={k} value={k}>
                          {SHAPE_NAMES[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Swatches label="Colour" value={selected.color} onChange={(hex) => updateLayer(selected.id, { color: hex })} testId="shape-colors" />
                  <Slider label="Fill strength" value={selected.opacity} min={0} max={1} step={0.01} format={pctFmt} onChange={(v) => updateLayer(selected.id, { opacity: v }, true)} />
                  {selected.kind === "rect" ? (
                    <Slider label="Rounded corners" value={selected.radius} min={0} max={0.2} step={0.001} format={(v) => `${Math.round(v * out.width)} px`} onChange={(v) => updateLayer(selected.id, { radius: v }, true)} />
                  ) : null}
                  {selected.kind === "rect" || selected.kind === "ellipse" ? (
                    <Section title="Outline" open={Boolean(selected.stroke)}>
                      <Toggle label="Outline" checked={Boolean(selected.stroke)} onChange={(v) => updateLayer(selected.id, { stroke: v ? { color: "#FFFFFF", width: 0.003 } : null })} testId="shape-stroke" />
                      {selected.stroke ? (
                        <>
                          <Swatches label="Outline colour" value={selected.stroke.color} onChange={(hex) => updateLayer(selected.id, { stroke: { ...selected.stroke!, color: hex } })} />
                          <Slider label="Thickness" value={selected.stroke.width} min={0.001} max={0.03} step={0.001} format={(v) => `${Math.round(v * out.width)} px`} onChange={(v) => updateLayer(selected.id, { stroke: { ...selected.stroke!, width: v } }, true)} />
                        </>
                      ) : null}
                    </Section>
                  ) : null}
                </fieldset>
              ) : null}

              <Section title="Position, size and rotation" open testId="layer-arrange">
                <fieldset disabled={disabled} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <NumberInput label="X" unit="px" value={Math.round(selected.box.x * out.width)} onChange={(v) => updateLayer(selected.id, { box: { ...selected.box, x: v / out.width } })} testId="layer-x" />
                    <NumberInput label="Y" unit="px" value={Math.round(selected.box.y * out.height)} onChange={(v) => updateLayer(selected.id, { box: { ...selected.box, y: v / out.height } })} testId="layer-y" />
                    <NumberInput label="Width" unit="px" min={4} max={out.width * 2} value={Math.round(selected.box.w * out.width)} onChange={(v) => updateLayer(selected.id, { box: { ...selected.box, w: v / out.width } })} testId="layer-w" />
                    {selected.type !== "text" ? (
                      <NumberInput label="Height" unit="px" min={2} max={out.height * 2} value={Math.round(selected.box.h * out.height)} onChange={(v) => updateLayer(selected.id, { box: { ...selected.box, h: v / out.height } })} testId="layer-h" />
                    ) : null}
                  </div>
                  <div>
                    <span className="label">Line up with the slide</span>
                    <div className="grid grid-cols-6 gap-1" role="group" aria-label="Align to slide">
                      {ALIGN_ACTIONS.map((a) => (
                        <button key={a.key} type="button" className="btn-quiet btn-sm h-8 px-0 text-[0.6875rem]" title={a.title} onClick={() => alignToSlide(selected, a.key)} data-testid={`align-${a.key}`}>
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-2">
                    <Slider label="Rotation" value={selected.rotation} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(v) => updateLayer(selected.id, { rotation: v }, true)} testId="layer-rotation" />
                    <NumberInput label="Degrees" value={selected.rotation} min={-180} max={180} onChange={(v) => updateLayer(selected.id, { rotation: v })} />
                  </div>
                  {selected.type !== "shape" ? (
                    <Slider label="Opacity" value={selected.opacity} min={0} max={1} step={0.01} format={pctFmt} onChange={(v) => updateLayer(selected.id, { opacity: v }, true)} testId="layer-opacity" />
                  ) : null}
                </fieldset>
              </Section>
            </>
          )}
        </aside>
      </div>

      <Modal
        open={moreOpen}
        onClose={() => busy === null && setMoreOpen(false)}
        dismissible={busy === null}
        wide
        title="Same look, more slides"
        description={`Pick photos and the hub makes one slide per ${frames === 1 ? "photo" : `${frames} photos`} with this exact layout, text, fonts and colours, added to the end of the post. Change the words on each one afterwards if you need to.`}
        testId="more-dialog"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-3">
            {progress ? <span className="mr-auto text-[0.8125rem] text-fg-2" aria-live="polite" data-testid="more-progress">{progress}</span> : null}
            <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => setMoreOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled={busy !== null || picked.length === 0} onClick={makeMore} data-testid="more-confirm">
              {busy === "more" ? "Making slides…" : `Make ${Math.min(groupPhotos(picked, frames).length, Math.max(0, slotsLeft))} slide${groupPhotos(picked, frames).length === 1 ? "" : "s"}`}
            </button>
          </div>
        }
      >
        <p className="hint -mt-1 mb-3" data-testid="more-limit">
          Room for {Math.max(0, slotsLeft)} more slide{slotsLeft === 1 ? "" : "s"} (a carousel holds {MAX_CAROUSEL}). {picked.length} photo{picked.length === 1 ? "" : "s"} picked.
        </p>
        {allPhotos.length ? (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5" data-testid="more-photos">
            {allPhotos.map((p) => {
              const k = pickKey(p);
              const on = picked.includes(k);
              const n = picked.indexOf(k) + 1;
              return (
                <li key={k}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked((list) => (on ? list.filter((x) => x !== k) : list.length / frames >= slotsLeft ? list : [...list, k]))}
                    className={`relative block aspect-square w-full overflow-hidden rounded-sm border-2 ${on ? "border-brand-hi" : "border-line"}`}
                    title={p.label}
                    data-testid="more-photo"
                  >
                    <img src={p.url} alt={p.label} className="h-full w-full object-cover" />
                    {on ? <span className="absolute top-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-brand text-[0.75rem] font-semibold text-on-brand tabular-nums">{n}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted">No photos yet. Upload photos to the post or add reference photos to a marketing item first.</p>
        )}
      </Modal>

      <Modal
        open={tplOpen}
        onClose={() => busy === null && setTplOpen(false)}
        dismissible={busy === null}
        title="Save as a template"
        description="The whole team can start any slide from it: same layout, fonts, colours and words."
        testId="template-dialog"
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => setTplOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled={busy !== null || !tplName.trim()} onClick={saveTemplate} data-testid="template-confirm">
              {busy === "template" ? "Saving…" : "Save template"}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="label">Name</span>
            <input className="field" value={tplName} onChange={(e) => setTplName(e.target.value)} maxLength={80} placeholder="Product launch, green" data-testid="template-name" />
          </label>
          <label className="flex items-start gap-2 text-[0.875rem]">
            <input type="checkbox" className="mt-1" checked={tplKeep} onChange={(e) => setTplKeep(e.target.checked)} data-testid="template-keep" />
            <span>
              Keep the photos in it
              <span className="hint mt-0 block">Leave this off to keep the frames empty for new photos. Turn it on for a logo or a background you always use.</span>
            </span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
