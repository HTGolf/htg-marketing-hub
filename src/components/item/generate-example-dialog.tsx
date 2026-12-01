"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { SparkIcon } from "@/components/ui/icons";
import { ASPECT_RATIOS, type AspectRatio } from "@/lib/images/types";
import { PHOTO_TAGS, type PhotoTag, type PhotoView } from "@/lib/photos";

async function readError(res: Response, fallback: string): Promise<{ message: string; code?: string }> {
  const body = await res.json().catch(() => ({}));
  const message = typeof body.error === "string" && body.error && !/^\s*[[{]/.test(body.error) ? body.error : fallback;
  return { message, code: typeof body.code === "string" ? body.code : undefined };
}

/**
 * Write (or edit) a prompt, then ask the image generator for one example. The prompt is drafted by the
 * cheapest model from the item and brief, optionally borrowing direction from one reference photo.
 */
export function GenerateExampleDialog({
  open,
  itemId,
  photos,
  onClose,
  onStarted,
}: {
  open: boolean;
  itemId: string;
  photos: PhotoView[];
  onClose: () => void;
  onStarted: (photo: PhotoView) => void;
}) {
  const uid = useId();
  const refs = photos.filter((p) => p.status === "ready" && p.source === "upload");
  const [referenceId, setReferenceId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [aspect, setAspect] = useState<AspectRatio>("3:2");
  const [caption, setCaption] = useState("AI example");
  const [tag, setTag] = useState<PhotoTag>("Look and feel");
  const [drafting, setDrafting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drafted = useRef(false);

  async function draft(refId: string) {
    setDrafting(true);
    setError(null);
    try {
      const res = await fetch(`/api/items/${itemId}/photos/prompt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referenceId: refId || null }),
      });
      if (!res.ok) {
        setError((await readError(res, "Couldn't write a prompt. You can write one yourself.")).message);
        return;
      }
      const body = await res.json();
      setPrompt(String(body.prompt ?? ""));
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setDrafting(false);
    }
  }

  // Draft a first prompt as soon as the dialog opens, once.
  useEffect(() => {
    if (open && !drafted.current) {
      drafted.current = true;
      void draft("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (prompt.trim().length < 10) {
      setError("Write a little more in the prompt.");
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const res = await fetch(`/api/items/${itemId}/photos/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, aspectRatio: aspect, caption, tag }),
      });
      if (!res.ok) {
        setError((await readError(res, "The example couldn't be started. Please try again.")).message);
        return;
      }
      const body = await res.json();
      onStarted(body.photo as PhotoView);
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setStarting(false);
    }
  }

  const busy = drafting || starting;
  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!starting}
      testId="example-dialog"
      title="Generate an example"
      description="An AI picture of the intended look, saved to References with an “AI example” badge. Each one costs a few cents and counts toward the monthly AI spend cap."
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-quiet" onClick={onClose} disabled={starting}>
            Cancel
          </button>
          <button type="submit" form={`${uid}-form`} className="btn-primary" disabled={busy || !prompt.trim()}>
            <SparkIcon size={16} />
            {starting ? "Starting…" : "Generate example"}
          </button>
        </div>
      }
    >
      <form id={`${uid}-form`} className="space-y-5" onSubmit={start}>
        {refs.length ? (
          <div>
            <label htmlFor={`${uid}-ref`} className="label">
              Borrow direction from a photo <span className="label-note">(optional)</span>
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <select
                id={`${uid}-ref`}
                className="field"
                value={referenceId}
                onChange={(e) => setReferenceId(e.target.value)}
                disabled={busy}
              >
                <option value="">None</option>
                {refs.map((p, i) => (
                  <option key={p.id} value={p.id}>
                    {p.caption.trim() ? p.caption.slice(0, 60) : `Photo ${i + 1}`} · {p.tag}
                  </option>
                ))}
              </select>
              <button type="button" className="btn-ghost shrink-0" onClick={() => void draft(referenceId)} disabled={busy}>
                {drafting ? "Writing…" : "Rewrite prompt"}
              </button>
            </div>
          </div>
        ) : null}

        <div>
          <div className="mb-1.5 flex items-end justify-between gap-3">
            <label htmlFor={`${uid}-prompt`} className="label mb-0">
              Prompt
            </label>
            {refs.length ? null : (
              <button type="button" className="btn-quiet btn-sm -mr-2" onClick={() => void draft("")} disabled={busy}>
                {drafting ? "Writing…" : "Rewrite prompt"}
              </button>
            )}
          </div>
          <textarea
            id={`${uid}-prompt`}
            rows={6}
            maxLength={1200}
            className="field"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={drafting ? "Writing a prompt from the item and brief…" : "Describe the photo you want to see."}
            aria-busy={drafting}
            disabled={starting}
          />
          <p className="hint">Edit freely. Describe people in general terms only, never by name.</p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <fieldset>
            <legend className="label">Shape</legend>
            <div className="seg" role="radiogroup" aria-label="Shape">
              {ASPECT_RATIOS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  role="radio"
                  aria-checked={aspect === a.value}
                  className="seg-item"
                  onClick={() => setAspect(a.value)}
                  disabled={starting}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`${uid}-tag`} className="label">
              Tag
            </label>
            <select id={`${uid}-tag`} className="field" value={tag} onChange={(e) => setTag(e.target.value as PhotoTag)} disabled={starting}>
              {PHOTO_TAGS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={`${uid}-caption`} className="label">
            Caption
          </label>
          <input
            id={`${uid}-caption`}
            className="field"
            maxLength={300}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            disabled={starting}
          />
        </div>
        {error ? (
          <p role="alert" className="rounded-lg border border-bad-line bg-bad-wash px-4 py-3 text-sm text-fg">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
