"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { CheckIcon, ImageIcon, SparkIcon, UploadIcon } from "@/components/ui/icons";
import type { SavedPhoto } from "@/app/api/instagram/photos/route";
import { AI_BRIEF_MAX, type AiPost } from "@/lib/instagram/ai-post";
import { RATIO_LABEL, RATIO_VALUE, cropAround } from "@/lib/instagram/rules";
import type { MediaView } from "@/lib/instagram/types";
import { CroppedImage } from "./ig-preview";

/**
 * "Choose saved photos": photos the team already uploaded (item references, AI examples, other posts' photos), picked
 * several at a time. Adding copies them into this post.
 */
export function SavedPhotosPicker({
  open,
  postId,
  room,
  onClose,
  onAdd,
}: {
  open: boolean;
  postId: string;
  /** How many more photos fit in the post. */
  room: number;
  onClose: () => void;
  onAdd: (refs: string[]) => void;
}) {
  const [photos, setPhotos] = useState<SavedPhoto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [filter, setFilter] = useState<"all" | "item" | "post">("all");

  useEffect(() => {
    if (!open) return;
    let live = true;
    fetch(`/api/instagram/photos?exclude=${postId}`, { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { photos?: SavedPhoto[]; error?: string };
        if (!live) return;
        if (!res.ok) setError(body.error ?? "Couldn't load the saved photos.");
        else {
          setError(null);
          setPhotos(body.photos ?? []);
        }
      })
      .catch(() => live && setError("Couldn't reach the hub. Check your connection."));
    return () => {
      live = false;
    };
  }, [open, postId]);

  const shown = (photos ?? []).filter((p) => filter === "all" || p.ref.startsWith(`${filter}:`));
  const toggle = (ref: string) =>
    setPicked((list) => (list.includes(ref) ? list.filter((r) => r !== ref) : list.length >= room ? list : [...list, ref]));
  const close = () => {
    setPicked([]);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      wide
      title="Choose saved photos"
      description={room > 0 ? `Pick up to ${room} photo${room === 1 ? "" : "s"}: reference photos and AI examples from your items, and photos from other posts. They are copied into this post.` : "This post is full (10 photos). Remove one to add another."}
      testId="saved-photos"
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!picked.length}
            onClick={() => {
              onAdd(picked);
              setPicked([]);
            }}
            data-testid="saved-photos-add"
          >
            {picked.length ? `Add ${picked.length} photo${picked.length === 1 ? "" : "s"}` : "Add photos"}
          </button>
        </>
      }
    >
      <div className="seg mb-4" role="radiogroup" aria-label="Show">
        {(
          [
            ["all", "All"],
            ["item", "From items"],
            ["post", "From posts"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={filter === k} className="seg-item" onClick={() => setFilter(k)}>
            {label}
          </button>
        ))}
      </div>
      {error ? (
        <p className="text-[0.875rem] text-bad" role="alert">
          {error}
        </p>
      ) : photos === null ? (
        <p className="text-[0.875rem] text-muted">Loading photos…</p>
      ) : shown.length === 0 ? (
        <p className="text-[0.875rem] text-muted" data-testid="saved-photos-empty">
          No saved photos yet. Upload photos here, or add reference photos to an item.
        </p>
      ) : (
        <ul className="grid max-h-[55vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4 lg:grid-cols-5" data-testid="saved-photos-grid">
          {shown.map((p) => {
            const on = picked.includes(p.ref);
            const n = picked.indexOf(p.ref) + 1;
            return (
              <li key={p.ref}>
                <button
                  type="button"
                  onClick={() => toggle(p.ref)}
                  aria-pressed={on}
                  className={`group relative block aspect-square w-full overflow-hidden rounded-md bg-panel-hi text-left ring-offset-2 ring-offset-bg transition ${on ? "ring-2 ring-brand-hi" : "hover:opacity-90"}`}
                  data-testid="saved-photo"
                  data-ref={p.ref}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.label} className="absolute inset-0 h-full w-full object-cover" />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-1.5 pt-5 text-[0.6875rem] leading-tight text-white">
                    <span className="block truncate font-semibold">{p.label}</span>
                    <span className="block truncate opacity-80">{p.from}</span>
                  </span>
                  {on ? (
                    <span className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-[0.75rem] font-semibold text-on-brand tabular-nums">
                      {n}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

/**
 * The "Build with AI" card at the top of the composer: get photos in (upload or choose saved ones), say what the
 * post is about, and let Claude look at the photos and propose the post. Applying it is one click, then everything
 * stays editable below.
 */
export function AiBuildPanel({
  postId,
  media,
  busy,
  disabled,
  onChooseSaved,
  onApply,
}: {
  postId: string;
  media: MediaView[];
  busy: string | null;
  disabled: boolean;
  onChooseSaved: () => void;
  onApply: (proposal: AiPost, caption: string, remove: string[]) => Promise<boolean>;
}) {
  const [brief, setBrief] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<AiPost | null>(null);
  const [pick, setPick] = useState(0);
  const [remove, setRemove] = useState<string[]>([]);
  const [skipped, setSkipped] = useState(0);
  const byId = new Map(media.map((m) => [m.id, m]));

  async function build() {
    setWorking(true);
    setError(null);
    const res = await fetch(`/api/instagram/posts/${postId}/ai-build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brief }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { proposal?: AiPost; skipped?: number; error?: string } | undefined;
    setWorking(false);
    if (!res?.ok || !body?.proposal) {
      setError(body?.error ?? "Couldn't reach the hub. Check your connection.");
      return;
    }
    setProposal(body.proposal);
    setSkipped(body.skipped ?? 0);
    setPick(0);
    setRemove([]);
  }

  const none = media.length === 0;

  return (
    <section className="card relative overflow-hidden p-5 sm:p-6" aria-labelledby="ai-build-h" data-testid="ai-build">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ai-build-h" className="panel-title flex items-center gap-2">
            <SparkIcon size={17} className="text-brand-hi" />
            Build this post with AI
          </h2>
          <p className="mt-1 max-w-2xl text-[0.8125rem] leading-relaxed text-fg-2">
            Upload photos or choose ones you&apos;ve already saved. The AI looks at them and writes three captions in the brand voice, picks the cover and slide
            order, the crop and what to keep in frame. You choose, then edit anything below.
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label htmlFor="ig-upload" className={`btn-secondary btn-sm cursor-pointer ${disabled ? "pointer-events-none opacity-50" : ""}`}>
          <UploadIcon size={15} />
          {busy === "upload" ? "Uploading…" : "Upload photos"}
        </label>
        <button type="button" className="btn-secondary btn-sm" disabled={disabled} onClick={onChooseSaved} data-testid="ai-choose-saved">
          <ImageIcon size={15} />
          {busy === "saved" ? "Adding…" : "Choose saved photos"}
        </button>
        <span className="text-[0.8125rem] text-muted tabular-nums" data-testid="ai-photo-count">
          {none ? "No photos yet" : `${media.length} photo${media.length === 1 ? "" : "s"} in this post`}
        </span>
      </div>
      {!none ? (
        <ul className="mt-3 flex gap-1.5 overflow-x-auto pb-1" aria-label="Photos the AI will see">
          {media.map((m) => (
            <li key={m.id} className="relative h-14 w-14 shrink-0 overflow-hidden rounded-[5px] bg-panel-hi">
              {m.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.url} alt="" className="absolute inset-0 h-full w-full object-cover" />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <label className="mt-4 block">
        <span className="label">What&apos;s this post about? (optional)</span>
        <textarea
          className="field min-h-[4.5rem]"
          maxLength={AI_BRIEF_MAX}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          placeholder="e.g. Launch of the new 56° wedge, focus on spin out of the rough. Mention the fitting day on Saturday."
          disabled={disabled || working}
          data-testid="ai-brief"
        />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={disabled || working || none} onClick={build} data-testid="ai-build-go">
          <SparkIcon size={16} />
          {working ? "Looking at the photos…" : proposal ? "Try again" : "Build the post with AI"}
        </button>
        <span className="hint !mt-0">{none ? "Add at least one photo first." : "Uses Claude Sonnet on the photos, a few cents a post, within the monthly AI cap."}</span>
      </div>
      {error ? (
        <p className="mt-3 text-[0.8125rem] text-bad" role="alert" data-testid="ai-build-error">
          {error}
        </p>
      ) : null}

      {proposal ? (
        <div className="mt-6 space-y-5 border-t border-line pt-5" data-testid="ai-proposal">
          {proposal.seen ? (
            <p className="text-[0.8125rem] text-fg-2" data-testid="ai-seen">
              <span className="font-semibold text-fg">What the AI saw:</span> {proposal.seen}
            </p>
          ) : null}
          {skipped ? <p className="text-[0.8125rem] text-warn">{skipped} photo{skipped === 1 ? "" : "s"} couldn&apos;t be read, so the AI didn&apos;t see {skipped === 1 ? "it" : "them"}.</p> : null}

          <div>
            <p className="label">Slides, in order · {RATIO_LABEL[proposal.ratio]}</p>
            <ol className="flex gap-3 overflow-x-auto pb-2" data-testid="ai-order">
              {proposal.photos.map((p, i) => {
                const m = byId.get(p.mediaId);
                if (!m) return null;
                const out = remove.includes(p.mediaId);
                return (
                  <li key={p.mediaId} className={`w-28 shrink-0 ${out ? "opacity-40" : ""}`} data-testid="ai-slide" data-media={p.mediaId}>
                    <div className="relative w-full overflow-hidden rounded-md bg-panel-hi" style={{ aspectRatio: String(RATIO_VALUE[proposal.ratio]) }}>
                      <CroppedImage image={{ url: m.url, crop: cropAround(m.width, m.height, proposal.ratio, 1, p.focusX, p.focusY) }} />
                      <span className="absolute top-1 left-1 rounded-full bg-scrim px-1.5 text-[0.6875rem] font-semibold tabular-nums">{i + 1}</span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[0.71875rem] leading-tight text-fg-2">{i === 0 ? "Cover" : p.role || `Slide ${i + 1}`}{i === 0 && p.role ? `: ${p.role.replace(/^cover:?\s*/i, "")}` : ""}</p>
                    {p.leaveOut ? (
                      <label className="mt-1 flex items-start gap-1.5 text-[0.6875rem] leading-tight text-warn">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={out}
                          onChange={(e) => setRemove((list) => (e.target.checked ? [...list, p.mediaId] : list.filter((x) => x !== p.mediaId)))}
                          data-testid="ai-remove"
                        />
                        <span>Remove? {p.leaveOut}</span>
                      </label>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </div>

          <fieldset>
            <legend className="label">Pick a caption</legend>
            <div className="grid gap-3 lg:grid-cols-3" role="radiogroup">
              {proposal.captions.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  role="radio"
                  aria-checked={pick === i}
                  onClick={() => setPick(i)}
                  className={`rounded-lg border p-3.5 text-left transition-colors ${pick === i ? "border-brand-line bg-brand-wash" : "border-line bg-panel hover:border-line-bright"}`}
                  data-testid="ai-caption"
                >
                  <span className="flex items-center justify-between gap-2 text-[0.75rem] font-semibold text-fg">
                    {c.angle || `Option ${i + 1}`}
                    {pick === i ? <CheckIcon size={15} strokeWidth={2.4} className="text-brand-hi" /> : null}
                  </span>
                  <span className="mt-2 block text-[0.8125rem] leading-relaxed whitespace-pre-line text-fg-2">{c.caption}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn-primary"
              disabled={disabled}
              onClick={async () => {
                if (await onApply(proposal, proposal.captions[pick]?.caption ?? "", remove)) setProposal(null);
              }}
              data-testid="ai-apply"
            >
              <CheckIcon size={16} strokeWidth={2.2} />
              {busy === "ai-apply" ? "Applying…" : "Use this"}
            </button>
            <button type="button" className="btn-ghost" onClick={() => setProposal(null)} data-testid="ai-dismiss">
              Dismiss
            </button>
            <span className="hint !mt-0">Sets the caption, slide order, crop shape and framing, and saves the draft. Nothing is posted.</span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
