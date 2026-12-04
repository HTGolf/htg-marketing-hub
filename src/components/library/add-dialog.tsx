"use client";

import { useRef, useState } from "react";
import { UploadIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { LIBRARY_BUCKET, LIBRARY_TYPES, MAX_LINKS, MAX_UPLOADS, checkDeclaredLibraryFile, splitLinks } from "@/lib/library";

async function errorText(res: Response, fallback: string) {
  const body = await res.json().catch(() => ({}));
  return typeof body.error === "string" && body.error && !/^\s*[[{]/.test(body.error) ? body.error : fallback;
}

type Line = { key: string; label: string; state: "working" | "done" | "error"; message?: string };

/** Add to the library: upload files from this computer, or paste Higgsfield result links for the server to copy. */
export function AddDialog({
  open,
  onClose,
  items,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  items: { id: string; title: string }[];
  onAdded: () => void;
}) {
  const [tab, setTab] = useState<"upload" | "links">("links");
  const [itemId, setItemId] = useState("");
  const [text, setText] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const setLine = (key: string, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function close() {
    if (busy) return;
    setLines([]);
    setFormError(null);
    onClose();
  }

  async function addLinks() {
    const links = splitLinks(text);
    setFormError(null);
    if (!links.length) return setFormError("Paste at least one link.");
    if (links.length > MAX_LINKS) return setFormError(`Paste up to ${MAX_LINKS} links at a time.`);
    setBusy(true);
    setLines(links.map((l) => ({ key: l, label: l, state: "working" })));
    try {
      const res = await fetch("/api/library/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ links, itemId: itemId || null }),
      });
      if (!res.ok) {
        setLines([]);
        setFormError(await errorText(res, "Couldn't add the links. Please try again."));
        return;
      }
      const body = (await res.json()) as { results: { link: string; ok: boolean; error?: string }[] };
      for (const r of body.results) setLine(r.link, r.ok ? { state: "done" } : { state: "error", message: r.error });
      const added = body.results.filter((r) => r.ok).length;
      if (added) {
        toast.success(added === 1 ? "Added to the library" : `${added} added to the library`);
        onAdded();
        // Keep only the links that failed, so they can be fixed and tried again.
        setText(body.results.filter((r) => !r.ok).map((r) => r.link).join("\n"));
      }
    } catch {
      setLines([]);
      setFormError("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function upload(files: File[]) {
    setFormError(null);
    if (!files.length) return;
    if (files.length > MAX_UPLOADS) return setFormError(`Pick up to ${MAX_UPLOADS} files at a time.`);
    const start: Line[] = files.map((f, i) => {
      const check = checkDeclaredLibraryFile(f);
      return { key: `${i}:${f.name}`, label: f.name, state: check.ok ? "working" : "error", message: check.ok ? undefined : check.error };
    });
    setLines(start);
    const ok = files.map((f, i) => ({ f, i })).filter(({ i }) => start[i].state === "working");
    if (!ok.length) return;
    setBusy(true);
    let added = 0;
    try {
      const res = await fetch("/api/library/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: ok.map(({ f }) => ({ name: f.name, type: f.type, size: f.size })) }),
      });
      if (!res.ok) {
        const message = await errorText(res, "The upload couldn't start. Please try again.");
        for (const { i } of ok) setLine(start[i].key, { state: "error", message });
        return;
      }
      const { uploads } = (await res.json()) as { uploads: ({ index: number; path: string; token: string } | { index: number; error: string })[] };
      const storage = createClient().storage.from(LIBRARY_BUCKET);
      await Promise.all(
        uploads.map(async (u) => {
          const { f, i } = ok[u.index];
          const key = start[i].key;
          try {
            if ("error" in u) throw new Error(u.error);
            const put = await storage.uploadToSignedUrl(u.path, u.token, await f.arrayBuffer(), { contentType: f.type });
            if (put.error) throw new Error("Couldn't be uploaded. Please try again.");
            const confirm = await fetch("/api/library/uploads", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ path: u.path, title: f.name.replace(/\.[a-z0-9]{2,5}$/i, "").slice(0, 200), itemId: itemId || null }),
            });
            if (!confirm.ok) throw new Error(await errorText(confirm, "Couldn't be saved."));
            added += 1;
            setLine(key, { state: "done" });
          } catch (e) {
            setLine(key, { state: "error", message: e instanceof Error ? e.message : "Couldn't be uploaded." });
          }
        }),
      );
      if (added) {
        toast.success(added === 1 ? "Added to the library" : `${added} added to the library`);
        onAdded();
      }
    } catch {
      for (const { i } of ok) setLine(start[i].key, { state: "error", message: "Network error. Check your connection and try again." });
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      dismissible={!busy}
      title="Add to the library"
      description="Higgsfield's API can't list what you made on its website, so add those here. Files are kept in the hub's own storage."
      testId="library-add"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-quiet" onClick={close} disabled={busy}>
            Done
          </button>
          {tab === "links" ? (
            <button type="button" className="btn-primary" onClick={addLinks} disabled={busy || !text.trim()}>
              {busy ? "Adding…" : "Add links"}
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={() => fileInput.current?.click()} disabled={busy}>
              <UploadIcon size={16} />
              {busy ? "Uploading…" : "Choose files"}
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <div className="seg" role="tablist" aria-label="How to add">
          <button type="button" role="tab" aria-selected={tab === "links"} aria-current={tab === "links"} className="seg-item" onClick={() => setTab("links")} disabled={busy}>
            Paste links
          </button>
          <button type="button" role="tab" aria-selected={tab === "upload"} aria-current={tab === "upload"} className="seg-item" onClick={() => setTab("upload")} disabled={busy}>
            Upload files
          </button>
        </div>

        {tab === "links" ? (
          <div>
            <label htmlFor="library-links" className="label">
              Higgsfield links <span className="label-note">one per line, up to {MAX_LINKS}</span>
            </label>
            <textarea
              id="library-links"
              className="field min-h-[7.5rem] font-mono text-[0.8125rem]"
              placeholder="https://d8j0ntlcm91z4.cloudfront.net/…/hf_20261202_….png"
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
              aria-invalid={formError ? true : undefined}
              aria-describedby="library-links-hint"
            />
            <p id="library-links-hint" className="hint">
              On higgsfield.ai, open a result, right-click the image or video and choose Copy image address (or Copy
              video address). Only Higgsfield&apos;s own addresses work, up to 50 MB each.
            </p>
          </div>
        ) : (
          <div>
            <p className="text-sm text-fg-2">JPG, PNG, WebP, MP4, MOV or WebM, up to 50 MB each and {MAX_UPLOADS} at a time.</p>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={LIBRARY_TYPES.join(",")}
              className="sr-only"
              data-testid="library-file-input"
              onChange={(e) => upload(Array.from(e.target.files ?? []))}
              aria-label="Choose files"
            />
          </div>
        )}

        <div>
          <label htmlFor="library-item" className="label">
            Link to an item <span className="label-note">optional</span>
          </label>
          <select id="library-item" className="field" value={itemId} onChange={(e) => setItemId(e.target.value)} disabled={busy}>
            <option value="">No item</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title}
              </option>
            ))}
          </select>
        </div>

        {formError ? (
          <p className="field-error" role="alert">
            {formError}
          </p>
        ) : null}

        {lines.length ? (
          <ul className="space-y-1.5 text-[0.8125rem]" aria-live="polite" data-testid="library-add-results">
            {lines.map((l) => (
              <li key={l.key} className="well flex min-w-0 flex-col gap-0.5 px-3 py-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="chip"
                    data-tone={l.state === "done" ? "good" : l.state === "error" ? "bad" : "neutral"}
                  >
                    {l.state === "done" ? "Added" : l.state === "error" ? "Not added" : "Working"}
                  </span>
                  <span className="truncate font-mono text-fg-2">{l.label}</span>
                </span>
                {l.message ? <span className="text-bad">{l.message}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Modal>
  );
}
