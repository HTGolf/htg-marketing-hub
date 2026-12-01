"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalIcon,
  ImageIcon,
  PencilIcon,
  SearchIcon,
  SparkIcon,
  TrashIcon,
  UploadIcon,
} from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import {
  ALLOWED_IMAGE_TYPES,
  MAX_PHOTOS_PER_ITEM,
  PHOTO_BUCKET,
  PHOTO_TAGS,
  checkDeclaredFile,
  type PhotoTag,
  type PhotoView,
} from "@/lib/photos";
import { GenerateExampleDialog } from "./generate-example-dialog";

export type ReferencesInitial = { ok: true; photos: PhotoView[] } | { ok: false; missing: boolean; message: string };

interface SearchIdea {
  query: string;
  url: string;
}

const POLL_MS = 3000;

async function errorText(res: Response, fallback: string) {
  const body = await res.json().catch(() => ({}));
  return typeof body.error === "string" && body.error && !/^\s*[[{]/.test(body.error) ? body.error : fallback;
}

const altText = (p: PhotoView) =>
  p.caption.trim() ? p.caption.trim() : p.source === "generated" ? `AI example, ${p.tag.toLowerCase()}` : `Reference photo, ${p.tag.toLowerCase()}`;

/** Reference photos: uploads and AI examples, Google Images ideas, and a lightbox. */
export function References({
  itemId,
  initial,
  imagesConfigured,
  imagesNotConnectedMessage,
}: {
  itemId: string;
  initial: ReferencesInitial;
  imagesConfigured: boolean;
  imagesNotConnectedMessage: string;
}) {
  const [photos, setPhotos] = useState<PhotoView[]>(initial.ok ? initial.photos : []);
  const [uploading, setUploading] = useState<string[]>([]);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [ideas, setIdeas] = useState<SearchIdea[] | null>(null);
  const [ideasBusy, setIdeasBusy] = useState(false);
  const [ideasError, setIdeasError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [exampleKey, setExampleKey] = useState(0);
  const [exampleOpen, setExampleOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const uid = useId();
  const refreshed = useRef(0);

  const setupMessage = initial.ok ? null : initial.message;
  const full = photos.length + uploading.length >= MAX_PHOTOS_PER_ITEM;
  const replace = (p: PhotoView) => setPhotos((all) => all.map((x) => (x.id === p.id ? p : x)));

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/items/${itemId}/photos`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const body = await res.json().catch(() => null);
    if (body?.photos) setPhotos(body.photos);
  }, [itemId]);

  // Signed URLs are short-lived: if one has expired, fetch fresh ones (at most once a minute).
  const onImageError = () => {
    if (Date.now() - refreshed.current < 60_000) return;
    refreshed.current = Date.now();
    void refresh();
  };

  // Keep asking about examples that are still generating.
  const generatingIds = photos.filter((p) => p.status === "generating").map((p) => p.id).join(",");
  // Bumped after each round so the next round is scheduled even when nothing changed.
  const [pollRound, setPollRound] = useState(0);
  useEffect(() => {
    if (!generatingIds) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      for (const id of generatingIds.split(",")) {
        const res = await fetch(`/api/items/${itemId}/photos/${id}/status`, { cache: "no-store" }).catch(() => null);
        if (stopped || !res?.ok) continue;
        const body = await res.json().catch(() => null);
        const photo = body?.photo as PhotoView | undefined;
        if (!photo) continue;
        setPhotos((all) => all.map((x) => (x.id === photo.id ? photo : x)));
        if (photo.status === "ready") toast.success("AI example ready");
        if (photo.status === "failed") toast.error(photo.error ?? "The example couldn't be made.");
      }
      if (!stopped) setPollRound((n) => n + 1);
    }, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [generatingIds, pollRound, itemId, toast]);

  async function upload(files: File[]) {
    if (!files.length) return;
    const errors: string[] = [];
    const ok = files.filter((f) => {
      const check = checkDeclaredFile(f);
      if (!check.ok) errors.push(check.error);
      return check.ok;
    });
    const room = MAX_PHOTOS_PER_ITEM - photos.length - uploading.length;
    if (ok.length > room) errors.push(`An item can have up to ${MAX_PHOTOS_PER_ITEM} photos, so ${ok.length - Math.max(0, room)} weren't added.`);
    const chosen = ok.slice(0, Math.max(0, room));
    setUploadErrors(errors);
    if (!chosen.length) return;
    setUploading((u) => [...u, ...chosen.map((f) => f.name)]);
    try {
      const res = await fetch(`/api/items/${itemId}/photos/upload-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: chosen.map((f) => ({ name: f.name, type: f.type, size: f.size })) }),
      });
      if (!res.ok) {
        setUploadErrors([...errors, await errorText(res, "The upload couldn't start. Please try again.")]);
        setUploading([]);
        return;
      }
      const { uploads } = (await res.json()) as {
        uploads: ({ index: number; path: string; token: string } | { index: number; error: string })[];
      };
      const storage = createClient().storage.from(PHOTO_BUCKET);
      let added = 0;
      await Promise.all(
        uploads.map(async (u) => {
          const file = chosen[u.index];
          try {
            if ("error" in u) throw new Error(u.error);
            const put = await storage.uploadToSignedUrl(u.path, u.token, await file.arrayBuffer(), { contentType: file.type });
            if (put.error) throw new Error(`${file.name} couldn't be uploaded. Please try again.`);
            const confirm = await fetch(`/api/items/${itemId}/photos`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ path: u.path }),
            });
            if (!confirm.ok) throw new Error(`${file.name}: ${await errorText(confirm, "couldn't be saved.")}`);
            const body = await confirm.json();
            setPhotos((all) => [body.photo as PhotoView, ...all]);
            added += 1;
          } catch (e) {
            setUploadErrors((list) => [...list, e instanceof Error ? e.message : `${file.name} couldn't be uploaded.`]);
          } finally {
            setUploading((list) => {
              const i = list.indexOf(file.name);
              return i === -1 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
            });
          }
        }),
      );
      if (added) toast.success(added === 1 ? "Photo added" : `${added} photos added`);
    } catch {
      setUploadErrors((e) => [...e, "Network error. Check your connection and try again."]);
      setUploading([]);
    }
  }

  async function findIdeas() {
    setIdeasBusy(true);
    setIdeasError(null);
    try {
      const res = await fetch(`/api/items/${itemId}/search-ideas`, { method: "POST" });
      if (!res.ok) {
        setIdeasError(await errorText(res, "Couldn't get search ideas. Please try again."));
        return;
      }
      const body = await res.json();
      setIdeas(body.ideas as SearchIdea[]);
    } catch {
      setIdeasError("Network error. Check your connection and try again.");
    } finally {
      setIdeasBusy(false);
    }
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (setupMessage || full) return;
    void upload(Array.from(e.dataTransfer.files));
  };

  const ready = photos.filter((p) => p.status === "ready" && p.url);

  return (
    <div
      onDragOver={(e) => {
        if (setupMessage || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      className="relative"
      data-testid="references"
    >
      {setupMessage ? (
        <p role="status" className="rounded-xl border border-dashed border-line-strong px-5 py-6 text-sm text-muted">
          {setupMessage}
        </p>
      ) : (
        <>
          <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <input
              ref={fileInput}
              id={`${uid}-file`}
              type="file"
              accept={ALLOWED_IMAGE_TYPES.join(",")}
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <button type="button" className="btn-secondary" onClick={() => fileInput.current?.click()} disabled={full}>
              <UploadIcon size={16} />
              Add photos
            </button>
            <button type="button" className="btn-ghost" onClick={() => void findIdeas()} disabled={ideasBusy}>
              <SearchIcon size={16} />
              {ideasBusy ? "Finding ideas…" : ideas ? "New search ideas" : "Find more on Google"}
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={!imagesConfigured || full}
              aria-describedby={!imagesConfigured ? `${uid}-noimg` : undefined}
              onClick={() => {
                setExampleKey((k) => k + 1);
                setExampleOpen(true);
              }}
            >
              <SparkIcon size={16} />
              Generate an example
            </button>
            <p className="text-[0.78125rem] text-muted sm:ml-auto">
              {photos.length} of {MAX_PHOTOS_PER_ITEM} · JPG, PNG or WebP up to 8 MB
            </p>
          </div>
          {!imagesConfigured ? (
            <p id={`${uid}-noimg`} className="-mt-2 mb-5 text-[0.8125rem] text-muted" data-testid="images-not-connected">
              {imagesNotConnectedMessage}
            </p>
          ) : null}

          {ideasError ? (
            <p role="alert" className="mb-4 text-sm font-medium text-bad">
              {ideasError}
            </p>
          ) : null}
          {ideas ? (
            <div className="mb-6" data-testid="search-ideas">
              <p className="mb-2 text-[0.8125rem] text-muted">Opens Google Images in a new tab.</p>
              <ul className="chip-rail" aria-label="Google Images searches">
                {ideas.map((i) => (
                  <li key={i.query}>
                    <a href={i.url} target="_blank" rel="noopener noreferrer" className="filter-chip">
                      {i.query}
                      <ExternalIcon size={13} className="text-muted" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {uploadErrors.length ? (
            <ul role="alert" className="mb-4 space-y-1 rounded-lg border border-bad-line bg-bad-wash px-4 py-3 text-sm text-fg">
              {uploadErrors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          ) : null}

          {photos.length === 0 && uploading.length === 0 ? (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className={`empty-state w-full transition-colors duration-200 hover:border-line-bright hover:bg-panel ${
                dragging ? "border-brand-line bg-brand-wash" : ""
              }`}
            >
              <span className="empty-icon" aria-hidden>
                <ImageIcon size={20} />
              </span>
              <span className="empty-title">No reference photos yet</span>
              <span className="empty-text">
                Drop photos here or choose files: a look you like, a location, wardrobe, a product angle. The Creative Director
                sees up to six of them when it plans.
              </span>
            </button>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Reference photos">
              {uploading.map((name, i) => (
                <li key={`up-${i}-${name}`} className="card flex aspect-[4/3] flex-col items-center justify-center gap-2 p-3 text-center" role="status">
                  <span className="h-1 w-2/3 overflow-hidden rounded-full bg-panel-2">
                    <span className="block h-full w-2/5 animate-progress bg-brand-hi" />
                  </span>
                  <span className="max-w-full truncate text-[0.75rem] text-muted">Uploading {name}</span>
                </li>
              ))}
              {photos.map((p) => (
                <PhotoCard
                  key={p.id}
                  photo={p}
                  itemId={itemId}
                  onOpen={() => setLightbox(ready.findIndex((r) => r.id === p.id))}
                  onChange={replace}
                  onDeleted={() => setPhotos((all) => all.filter((x) => x.id !== p.id))}
                  onImageError={onImageError}
                />
              ))}
              {!full ? (
                <li>
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    className={`flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed text-[0.8125rem] text-muted transition-colors hover:border-line-bright hover:text-fg ${
                      dragging ? "border-brand-line bg-brand-wash text-fg" : "border-line-strong"
                    }`}
                  >
                    <UploadIcon size={18} />
                    Add or drop photos
                  </button>
                </li>
              ) : null}
            </ul>
          )}
          {dragging ? (
            <div aria-hidden className="pointer-events-none absolute inset-0 rounded-xl border-2 border-dashed border-brand-line bg-brand-wash" />
          ) : null}
        </>
      )}

      <Lightbox photos={ready} index={lightbox} onIndex={setLightbox} />
      {exampleOpen ? (
        <GenerateExampleDialog
          key={exampleKey}
          open={exampleOpen}
          itemId={itemId}
          photos={photos}
          onClose={() => setExampleOpen(false)}
          onStarted={(photo) => {
            setPhotos((all) => [photo, ...all]);
            setExampleOpen(false);
            toast.info(photo.status === "ready" ? "AI example ready" : "Generating the example. It appears here when it's ready.");
          }}
        />
      ) : null}
    </div>
  );
}

function PhotoCard({
  photo,
  itemId,
  onOpen,
  onChange,
  onDeleted,
  onImageError,
}: {
  photo: PhotoView;
  itemId: string;
  onOpen: () => void;
  onChange: (p: PhotoView) => void;
  onDeleted: () => void;
  onImageError: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [caption, setCaption] = useState(photo.caption);
  const [tag, setTag] = useState<PhotoTag>(photo.tag);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const uid = useId();
  const generated = photo.source === "generated";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await fetch(`/api/items/${itemId}/photos/${photo.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caption, tag }),
    }).catch(() => null);
    setPending(false);
    if (!res?.ok) {
      setError(res ? await errorText(res, "Couldn't save.") : "Network error.");
      return;
    }
    onChange((await res.json()).photo);
    setEditing(false);
    toast.success("Photo details saved");
  }

  async function remove() {
    setPending(true);
    const res = await fetch(`/api/items/${itemId}/photos/${photo.id}`, { method: "DELETE" }).catch(() => null);
    setPending(false);
    if (!res?.ok) {
      const msg = res ? await errorText(res, "Couldn't delete the photo.") : "Network error.";
      setError(msg);
      setConfirming(false);
      toast.error(msg);
      return;
    }
    toast.success("Photo deleted");
    onDeleted();
  }

  return (
    <li className="card flex min-w-0 flex-col overflow-hidden" data-testid="photo-card" data-source={photo.source} data-status={photo.status}>
      <div className="relative aspect-[4/3] bg-sunken">
        {photo.status === "ready" && photo.url ? (
          <button type="button" onClick={onOpen} className="group block h-full w-full" aria-label={`View larger: ${altText(photo)}`}>
            {/* Signed, short-lived URLs from a private bucket; next/image would cache them past expiry. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.url}
              alt={altText(photo)}
              loading="lazy"
              decoding="async"
              width={photo.width ?? undefined}
              height={photo.height ?? undefined}
              onError={onImageError}
              className="h-full w-full object-cover transition-transform duration-300 ease-studio group-hover:scale-[1.02]"
            />
          </button>
        ) : photo.status === "generating" ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-3 text-center" role="status">
            <span className="h-1 w-2/3 overflow-hidden rounded-full bg-panel-2">
              <span className="block h-full w-2/5 animate-progress bg-brand-hi" />
            </span>
            <span className="text-[0.75rem] text-muted">Generating the example…</span>
          </div>
        ) : photo.status === "failed" ? (
          <div className="flex h-full items-center justify-center px-3 text-center text-[0.75rem] text-bad" role="alert">
            {photo.error ?? "The example couldn't be made."}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-muted">
            <ImageIcon size={20} />
          </div>
        )}
        <span className="pointer-events-none absolute top-2 left-2 flex flex-wrap gap-1">
          {generated ? (
            <span className="pill min-h-[22px] border-brand-line bg-surface-2/90 px-2 text-[0.6875rem] text-fg" data-testid="ai-badge">
              <SparkIcon size={11} className="text-brand-hi" />
              AI example
            </span>
          ) : null}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
        {editing ? (
          <form onSubmit={save} className="space-y-2">
            <label htmlFor={`${uid}-cap`} className="sr-only">
              Caption
            </label>
            <textarea
              id={`${uid}-cap`}
              rows={2}
              maxLength={300}
              className="field px-2.5 py-1.5 text-[0.8125rem]"
              placeholder="What to take from this photo"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              autoFocus
            />
            <label htmlFor={`${uid}-tag`} className="sr-only">
              Tag
            </label>
            <select id={`${uid}-tag`} className="field py-1.5 text-[0.8125rem]" value={tag} onChange={(e) => setTag(e.target.value as PhotoTag)}>
              {PHOTO_TAGS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <button type="submit" className="btn-primary btn-sm flex-1" disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                className="btn-quiet btn-sm"
                onClick={() => {
                  setEditing(false);
                  setCaption(photo.caption);
                  setTag(photo.tag);
                }}
                disabled={pending}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : confirming ? (
          <div role="alertdialog" aria-labelledby={`${uid}-confirm`} className="space-y-2">
            <p id={`${uid}-confirm`} className="text-[0.8125rem] text-fg">
              Delete this photo? This cannot be undone.
            </p>
            <div className="flex gap-1.5">
              <button type="button" className="btn-ghost btn-sm flex-1" onClick={() => setConfirming(false)} disabled={pending} autoFocus>
                Keep
              </button>
              <button type="button" className="btn-danger btn-sm flex-1" onClick={() => void remove()} disabled={pending}>
                {pending ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-[0.6875rem] font-semibold tracking-[0.1em] text-muted uppercase">{photo.tag}</p>
            <p className={`line-clamp-2 text-[0.8125rem] leading-snug ${photo.caption ? "text-fg" : "text-muted"}`} data-testid="photo-caption">
              {photo.caption || "No caption"}
            </p>
            {error ? (
              <p role="alert" className="text-[0.75rem] text-bad">
                {error}
              </p>
            ) : null}
            <div className="mt-auto flex gap-1 pt-1">
              {photo.status !== "generating" ? (
                <button type="button" className="btn-quiet btn-sm -ml-2 min-h-8 px-2" onClick={() => setEditing(true)}>
                  <PencilIcon size={14} />
                  Edit<span className="sr-only"> caption and tag</span>
                </button>
              ) : null}
              {photo.mine ? (
                <button
                  type="button"
                  className="btn-quiet btn-sm ml-auto min-h-8 px-2 text-bad hover:text-bad"
                  onClick={() => setConfirming(true)}
                >
                  <TrashIcon size={14} />
                  Delete<span className="sr-only"> photo</span>
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </li>
  );
}

function Lightbox({ photos, index, onIndex }: { photos: PhotoView[]; index: number | null; onIndex: (i: number | null) => void }) {
  const open = index !== null && index >= 0 && index < photos.length;
  const p = open ? photos[index!] : null;
  const many = photos.length > 1;
  const go = (d: number) => {
    if (index === null) return;
    onIndex((index + d + photos.length) % photos.length);
  };
  return (
    <Modal open={open} onClose={() => onIndex(null)} title={p ? (p.caption.trim() || (p.source === "generated" ? "AI example" : "Reference photo")) : ""} description={p ? <>{p.tag}{p.source === "generated" ? " · AI example" : ""}</> : undefined} wide testId="lightbox">
      {p ? (
        <div
          className="space-y-4"
          onKeyDown={(e) => {
            if (!many) return;
            if (e.key === "ArrowRight") go(1);
            if (e.key === "ArrowLeft") go(-1);
          }}
        >
          <div className="relative flex items-center justify-center rounded-lg bg-sunken">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url ?? ""} alt={altText(p)} className="max-h-[62dvh] w-auto max-w-full rounded-lg object-contain" />
          </div>
          {p.source === "generated" && p.prompt ? (
            <div className="well px-4 py-3">
              <p className="eyebrow">Prompt</p>
              <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-fg-2">{p.prompt}</p>
            </div>
          ) : null}
          {many ? (
            <div className="flex items-center justify-between">
              <button type="button" className="btn-ghost btn-sm" onClick={() => go(-1)}>
                <ChevronLeftIcon size={16} />
                Previous
              </button>
              <span className="text-[0.8125rem] text-muted tabular-nums">
                {index! + 1} of {photos.length}
              </span>
              <button type="button" className="btn-ghost btn-sm" onClick={() => go(1)}>
                Next
                <ChevronRightIcon size={16} />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
