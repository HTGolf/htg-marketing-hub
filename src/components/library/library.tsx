"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { zipSync } from "fflate";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  FilmIcon,
  ImageIcon,
  PlusIcon,
  TrashIcon,
} from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { Banner } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { formatDate, todayIso } from "@/lib/format";
import { uniqueNames, type LibraryAsset, type LibraryFilter } from "@/lib/library";
import { AddDialog } from "./add-dialog";

const NOT_LINKED = "none";

export function formatBytes(n: number | null): string {
  if (!n) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

const dayOf = (iso: string) => formatDate(todayIso(new Date(iso)));

const ORIGIN_LABEL: Record<LibraryAsset["origin"], string> = {
  example: "AI example",
  upload: "Uploaded",
  link: "From Higgsfield link",
};

function saveBlob(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

async function errorText(res: Response, fallback: string) {
  const body = await res.json().catch(() => ({}));
  return typeof body.error === "string" && body.error && !/^\s*[[{]/.test(body.error) ? body.error : fallback;
}

/** Signed URLs last 15 minutes; refresh a little before that. */
const URL_FRESH_MS = 12 * 60 * 1000;

export function Library({
  initial,
  items,
  setupNeeded,
  truncated,
  loadError,
}: {
  initial: LibraryAsset[];
  items: { id: string; title: string }[];
  setupNeeded: boolean;
  truncated: boolean;
  loadError: string | null;
}) {
  const [assets, setAssets] = useState(initial);
  const [type, setType] = useState<LibraryFilter>("all");
  const [item, setItem] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const toast = useToast();
  const loadedAt = useRef(0);
  const lastRefresh = useRef(0);

  useEffect(() => {
    loadedAt.current = Date.now();
  }, []);

  const refresh = useCallback(async (): Promise<LibraryAsset[] | null> => {
    const res = await fetch("/api/library", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return null;
    const body = await res.json().catch(() => null);
    if (!Array.isArray(body?.assets)) return null;
    loadedAt.current = Date.now();
    setAssets(body.assets);
    setSelected((s) => new Set([...s].filter((r) => body.assets.some((a: LibraryAsset) => a.ref === r))));
    return body.assets as LibraryAsset[];
  }, []);

  // An expired signed URL: fetch fresh ones, at most once a minute.
  const onMediaError = () => {
    if (Date.now() - lastRefresh.current < 60_000) return;
    lastRefresh.current = Date.now();
    void refresh();
  };

  const itemOptions = useMemo(() => {
    const ids = new Set(assets.map((a) => a.item?.id).filter(Boolean));
    return items.filter((i) => ids.has(i.id));
  }, [assets, items]);
  const hasUnlinked = assets.some((a) => !a.item);

  const byItem = assets.filter((a) => !item || (item === NOT_LINKED ? !a.item : a.item?.id === item));
  const counts = {
    all: byItem.length,
    image: byItem.filter((a) => a.kind === "image").length,
    video: byItem.filter((a) => a.kind === "video").length,
  };
  const shown = byItem.filter((a) => type === "all" || a.kind === type);
  const selectedAssets = assets.filter((a) => selected.has(a.ref));
  const deletable = selectedAssets.filter((a) => a.canDelete);
  const openIndex = open ? shown.findIndex((a) => a.ref === open) : -1;
  const current = openIndex >= 0 ? shown[openIndex] : null;

  const toggle = (ref: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });

  /** Fresh copies of these assets, refreshing the signed URLs first when they are close to expiring. */
  async function fresh(list: LibraryAsset[]): Promise<LibraryAsset[]> {
    if (Date.now() - loadedAt.current < URL_FRESH_MS) return list;
    const all = await refresh();
    if (!all) return list;
    return list.map((a) => all.find((b) => b.ref === a.ref) ?? a);
  }

  async function bytesOf(a: LibraryAsset): Promise<Uint8Array> {
    if (!a.url) throw new Error("missing");
    const res = await fetch(a.url);
    if (!res.ok) throw new Error("fetch");
    return new Uint8Array(await res.arrayBuffer());
  }

  async function download(list: LibraryAsset[]) {
    if (!list.length) return;
    const key = list.length === 1 ? list[0].ref : "zip";
    setDownloading(key);
    try {
      const chosen = await fresh(list);
      if (chosen.length === 1) {
        const a = chosen[0];
        saveBlob(new Blob([new Uint8Array(await bytesOf(a))]), a.fileName);
        return;
      }
      const names = uniqueNames(chosen.map((a) => a.fileName));
      const files: Record<string, [Uint8Array, { level: 0 }]> = {};
      let failed = 0;
      for (const [i, a] of chosen.entries()) {
        try {
          // Images and videos are already compressed, so they are stored as they are.
          files[names[i]] = [await bytesOf(a), { level: 0 }];
        } catch {
          failed += 1;
        }
      }
      if (!Object.keys(files).length) throw new Error("none");
      const zipped = zipSync(files);
      saveBlob(new Blob([new Uint8Array(zipped)], { type: "application/zip" }), `higgsfield-library-${todayIso()}.zip`);
      if (failed) toast.error(`${failed} ${failed === 1 ? "file" : "files"} couldn't be downloaded and were left out of the zip.`);
    } catch {
      toast.error("Couldn't download. Check your connection and try again.");
    } finally {
      setDownloading(null);
    }
  }

  async function runDelete(refs: string[]) {
    setDeleting(true);
    let done = 0;
    let higgsfieldFailed = 0;
    const errors: string[] = [];
    for (const ref of refs) {
      const res = await fetch(`/api/library/assets/${encodeURIComponent(ref)}`, { method: "DELETE" }).catch(() => null);
      if (!res) {
        errors.push("Network error. Check your connection and try again.");
        continue;
      }
      if (!res.ok && res.status !== 404) {
        errors.push(await errorText(res, "Couldn't delete it. Please try again."));
        continue;
      }
      const body = await res.json().catch(() => ({}));
      if (body.higgsfield === "failed") higgsfieldFailed += 1;
      done += 1;
      setAssets((all) => all.filter((a) => a.ref !== ref));
      setSelected((s) => {
        const next = new Set(s);
        next.delete(ref);
        return next;
      });
    }
    setDeleting(false);
    setConfirm(null);
    if (open && refs.includes(open)) setOpen(null);
    if (done) toast.success(done === 1 ? "Deleted" : `${done} deleted`);
    if (higgsfieldFailed) {
      toast.info("Removed from the hub. Higgsfield's own copy couldn't be removed right now; it expires there within 7 days.");
    }
    if (errors.length) toast.error(errors[0]);
  }

  const toConfirm = confirm ? assets.filter((a) => confirm.includes(a.ref)) : [];

  return (
    <div data-testid="library">
      {loadError ? (
        <div className="mb-5">
          <Banner tone="error" role="alert">
            {loadError}
          </Banner>
        </div>
      ) : null}
      {setupNeeded ? (
        <div className="mb-5" data-testid="library-setup">
          <Banner tone="info" role="status">
            AI examples from items show here already. To add uploads and Higgsfield links, run migration 0011 in Supabase.
          </Banner>
        </div>
      ) : null}

      {/* Toolbar: type, item, Add */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="seg" role="radiogroup" aria-label="Show">
            {(
              [
                ["all", "All"],
                ["image", "Images"],
                ["video", "Videos"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={type === key}
                className="seg-item"
                onClick={() => setType(key)}
              >
                {label}
                <span className="text-muted tabular-nums">{counts[key]}</span>
              </button>
            ))}
          </div>
          {itemOptions.length || hasUnlinked ? (
            <label className="flex items-center gap-2">
              <span className="sr-only">Item</span>
              <select className="field min-h-10 w-auto max-w-[16rem] py-1.5 text-sm" value={item} onChange={(e) => setItem(e.target.value)}>
                <option value="">All items</option>
                {itemOptions.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
                {hasUnlinked ? <option value={NOT_LINKED}>Not linked to an item</option> : null}
              </select>
            </label>
          ) : null}
        </div>
        <button type="button" className="btn-primary self-start sm:self-auto" onClick={() => setAdding(true)} disabled={setupNeeded}>
          <PlusIcon size={16} />
          Add
        </button>
      </div>

      {truncated ? (
        <p className="mb-4 text-[0.8125rem] text-muted">Showing the newest 300 of each kind. Delete old ones to see further back.</p>
      ) : null}

      {/* Grid */}
      {shown.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden>
            <ImageIcon size={20} />
          </span>
          <p className="empty-title">{assets.length ? "Nothing matches" : "Nothing in the library yet"}</p>
          <p className="empty-text">
            {assets.length
              ? "Try another filter."
              : "AI examples made on items show up here. Use Add to upload files or paste links from Higgsfield."}
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-label="Library">
          {shown.map((a) => {
            const isSelected = selected.has(a.ref);
            return (
              <li
                key={a.ref}
                data-testid="library-card"
                data-kind={a.kind}
                className={`group relative flex min-w-0 flex-col overflow-hidden rounded-lg border bg-sunken transition-colors duration-200 ${
                  isSelected ? "border-brand-line shadow-[0_0_0_2px_var(--brand-wash)]" : "border-line hover:border-line-strong"
                }`}
              >
                <button
                  type="button"
                  className="relative block aspect-[4/3] w-full overflow-hidden bg-panel"
                  onClick={() => setOpen(a.ref)}
                  aria-label={`Open ${a.title}`}
                >
                  {a.url ? (
                    a.kind === "video" ? (
                      <video
                        src={`${a.url}#t=0.1`}
                        preload="metadata"
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                        onError={onMediaError}
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URLs from private storage
                      <img src={a.url} alt="" loading="lazy" className="h-full w-full object-cover" onError={onMediaError} />
                    )
                  ) : (
                    <span className="grid h-full w-full place-items-center text-muted">
                      <ImageIcon size={22} />
                    </span>
                  )}
                  {a.kind === "video" ? (
                    <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[0.6875rem] font-semibold text-white">
                      <FilmIcon size={12} />
                      Video
                    </span>
                  ) : null}
                </button>
                <label className="absolute top-2 left-2 grid h-8 w-8 cursor-pointer place-items-center rounded-md bg-black/55 backdrop-blur-sm">
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={isSelected}
                    onChange={() => toggle(a.ref)}
                    aria-label={`Select ${a.title}`}
                  />
                  <span
                    aria-hidden
                    className={`grid h-[18px] w-[18px] place-items-center rounded-[5px] border peer-focus-visible:ring-2 peer-focus-visible:ring-brand-line ${
                      isSelected ? "border-brand bg-brand text-on-brand" : "border-white/70 bg-transparent"
                    }`}
                  >
                    {isSelected ? <CheckIcon size={13} strokeWidth={2.6} /> : null}
                  </span>
                </label>
                <div className="flex min-w-0 flex-1 items-start gap-1 p-2.5 pr-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.8125rem] font-medium text-fg" title={a.title}>
                      {a.title}
                    </p>
                    <p className="mt-0.5 truncate text-[0.75rem] text-muted">
                      {[dayOf(a.created_at), a.item?.title, formatBytes(a.sizeBytes)].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn-quiet btn-icon hidden h-8 w-8 sm:inline-flex"
                    onClick={() => download([a])}
                    disabled={downloading !== null || !a.url}
                    aria-label={`Download ${a.title}`}
                  >
                    <DownloadIcon size={16} />
                  </button>
                  {a.canDelete ? (
                    <button
                      type="button"
                      className="btn-quiet btn-icon hidden h-8 w-8 hover:text-bad sm:inline-flex"
                      onClick={() => setConfirm([a.ref])}
                      aria-label={`Delete ${a.title}`}
                    >
                      <TrashIcon size={16} />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Selection bar */}
      {selected.size ? (
        <div
          className="card-solid fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-2xl flex-wrap items-center gap-2 px-4 py-3 lg:bottom-6 lg:left-[calc(76px+1.5rem)]"
          role="region"
          aria-label="Selection"
          data-testid="selection-bar"
        >
          <p className="mr-auto text-sm font-medium text-fg">{selected.size} selected</p>
          <button type="button" className="btn-quiet btn-sm" onClick={() => setSelected(new Set(shown.map((a) => a.ref)))}>
            Select all {shown.length}
          </button>
          <button type="button" className="btn-quiet btn-sm" onClick={() => setSelected(new Set())}>
            Clear
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => download(selectedAssets)}
            disabled={downloading !== null}
          >
            <DownloadIcon size={15} />
            {downloading === "zip" ? "Zipping…" : selectedAssets.length > 1 ? "Download zip" : "Download"}
          </button>
          <button
            type="button"
            className="btn-danger btn-sm"
            onClick={() => setConfirm(deletable.map((a) => a.ref))}
            disabled={!deletable.length}
            title={deletable.length < selectedAssets.length ? "Only the person who added an asset can delete it." : undefined}
          >
            <TrashIcon size={15} />
            Delete {deletable.length || ""}
          </button>
        </div>
      ) : null}

      {/* Viewer */}
      <Modal
        open={Boolean(current)}
        onClose={() => setOpen(null)}
        title={current?.title ?? ""}
        description={current ? [ORIGIN_LABEL[current.origin], dayOf(current.created_at)].join(" · ") : undefined}
        wide
        testId="library-viewer"
        footer={
          current ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn-quiet btn-icon"
                aria-label="Previous"
                disabled={openIndex <= 0}
                onClick={() => setOpen(shown[openIndex - 1]?.ref ?? null)}
              >
                <ChevronLeftIcon size={18} />
              </button>
              <button
                type="button"
                className="btn-quiet btn-icon"
                aria-label="Next"
                disabled={openIndex >= shown.length - 1}
                onClick={() => setOpen(shown[openIndex + 1]?.ref ?? null)}
              >
                <ChevronRightIcon size={18} />
              </button>
              <span className="mr-auto" />
              {current.canDelete ? (
                <button type="button" className="btn-danger" onClick={() => setConfirm([current.ref])}>
                  <TrashIcon size={16} />
                  Delete
                </button>
              ) : null}
              <button type="button" className="btn-primary" onClick={() => download([current])} disabled={downloading !== null}>
                <DownloadIcon size={16} />
                {downloading === current.ref ? "Downloading…" : "Download"}
              </button>
            </div>
          ) : null
        }
      >
        {current ? (
          <div className="space-y-4">
            <div className="grid place-items-center overflow-hidden rounded-lg bg-black">
              {current.url ? (
                current.kind === "video" ? (
                  <video key={current.ref} src={current.url} controls playsInline className="max-h-[60dvh] w-full" onError={onMediaError} />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URLs from private storage
                  <img src={current.url} alt={current.title} className="max-h-[60dvh] w-auto object-contain" onError={onMediaError} />
                )
              ) : (
                <p className="p-10 text-sm text-muted">This file can&apos;t be shown right now.</p>
              )}
            </div>
            <dl className="grid gap-x-6 gap-y-2 text-[0.8125rem] sm:grid-cols-2">
              {current.item ? (
                <div>
                  <dt className="text-muted">Item</dt>
                  <dd>
                    <Link href={`/items/${current.item.id}`} className="btn-link">
                      {current.item.title}
                    </Link>
                  </dd>
                </div>
              ) : null}
              {current.width && current.height ? (
                <div>
                  <dt className="text-muted">Size</dt>
                  <dd className="text-fg tabular-nums">
                    {current.width} × {current.height}
                    {current.sizeBytes ? ` · ${formatBytes(current.sizeBytes)}` : ""}
                  </dd>
                </div>
              ) : current.sizeBytes ? (
                <div>
                  <dt className="text-muted">File size</dt>
                  <dd className="text-fg tabular-nums">{formatBytes(current.sizeBytes)}</dd>
                </div>
              ) : null}
              {current.prompt ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted">Prompt</dt>
                  <dd className="mt-0.5 leading-relaxed text-fg-2">{current.prompt}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        ) : null}
      </Modal>

      {/* Delete confirmation */}
      <Modal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        dismissible={!deleting}
        title={toConfirm.length === 1 ? "Delete this?" : `Delete ${toConfirm.length} assets?`}
        testId="library-delete"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => setConfirm(null)} disabled={deleting}>
              Cancel
            </button>
            <button type="button" className="btn-danger" onClick={() => confirm && runDelete(confirm)} disabled={deleting}>
              <TrashIcon size={16} />
              {deleting ? "Deleting…" : "Delete for good"}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-fg-2">
          <p>
            {toConfirm.length === 1 ? `"${toConfirm[0]?.title}" is` : "These are"} removed from the hub for everyone. This
            can&apos;t be undone, so download anything you want to keep first.
          </p>
          {toConfirm.some((a) => a.onHiggsfield) ? (
            <p>The hub also asks Higgsfield to delete its own copy of anything the hub generated.</p>
          ) : null}
          {toConfirm.some((a) => a.origin === "example") ? (
            <p>AI examples are also removed from their item&apos;s References.</p>
          ) : null}
        </div>
      </Modal>

      <AddDialog
        open={adding}
        onClose={() => setAdding(false)}
        items={items}
        onAdded={() => {
          void refresh();
        }}
      />
    </div>
  );
}
