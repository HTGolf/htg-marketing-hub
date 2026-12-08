"use client";

/* eslint-disable @next/next/no-img-element -- signed storage links */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Modal } from "@/components/ui/modal";
import { Banner } from "@/components/ui/page-header";
import { ArrowLeftIcon, ArrowRightIcon, CalendarIcon, CopyIcon, DownloadIcon, ExternalIcon, ImageIcon, PencilIcon, SendIcon, SparkIcon, TrashIcon, UploadIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { exportSizeLabel } from "@/lib/instagram/export";
import type { AiPost } from "@/lib/instagram/ai-post";
import { MAX_CAPTION, MAX_CAROUSEL, MAX_HASHTAGS, MAX_MENTIONS, RATIO_LABEL, RATIO_VALUE, captionStats, cropAround, maxMedia, normalizeCrop, postProblems } from "@/lib/instagram/rules";
import { formatTeamDateTime, goesOutNote, nextDailyCheck, utcToZoned, withinPhrase, zonedToUtc } from "@/lib/instagram/time";
import { CROP_RATIOS, INSTAGRAM_BUCKET, type Crop, type CropRatio, type MediaView, type PostFormat, type PostView } from "@/lib/instagram/types";
import { createClient } from "@/lib/supabase/client";
import { AiBuildPanel, SavedPhotosPicker } from "./ai-build";
import { CropEditor } from "./crop-editor";
import { FeedPreview, GridPreview, type PreviewImage } from "./ig-preview";
import { PLACEHOLDER_USERNAME, PostStatusChip, type ConnectionView } from "./shared";

interface Props {
  initial: PostView;
  items: { id: string; title: string }[];
  connection: ConnectionView;
  /** everyMinutes: how soon scheduled posts go out (null: the next daily check); stale: on-time publishing stopped checking in. */
  scheduling: { ready: boolean; missing: string[]; everyMinutes: number | null; stale?: boolean };
}

interface ItemPhoto {
  id: string;
  caption: string;
  url: string | null;
  status: string;
}

type Dialog = { kind: "publish" | "schedule"; hash: string; images: (string | null)[] };

const snapshot = (p: { format: PostFormat; caption: string; ratio: CropRatio; itemId: string | null; media: MediaView[] }) =>
  JSON.stringify([p.format, p.caption, p.ratio, p.itemId, p.media.map((m) => [m.id, ...(["x", "y", "w", "h"] as const).map((k) => m.crop[k].toFixed(5))])]);

async function readJson(res: Response | null): Promise<Record<string, unknown>> {
  if (!res) return { error: "Couldn't reach the hub. Check your connection." };
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

const noSubscribe = () => () => {};

/** Tomorrow at 9:00 in Los Angeles, as the schedule picker's default. */
function defaultSlot(): { date: string; time: string } {
  const z = utcToZoned(new Date(Date.now() + 86_400_000));
  return { date: z.date, time: "09:00" };
}

export function Composer({ initial, items, connection, scheduling }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [saved, setSaved] = useState<PostView>(initial);
  const [format, setFormat] = useState<PostFormat>(initial.format === "reel" ? "feed" : initial.format);
  const [caption, setCaption] = useState(initial.caption);
  const [ratio, setRatio] = useState<CropRatio>(initial.cropRatio);
  const [itemId, setItemId] = useState<string | null>(initial.itemId);
  const [media, setMedia] = useState<MediaView[]>(initial.media);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [slot, setSlot] = useState(() => {
    if (initial.scheduledAt) return utcToZoned(initial.scheduledAt);
    // A draft planned on the planner: schedule it for its planned day and time.
    if (initial.plannedAt && Date.parse(initial.plannedAt) > Date.now() + 60_000) return utcToZoned(initial.plannedAt);
    return defaultSlot();
  });
  const [plan, setPlan] = useState(() => (initial.plannedAt ? utcToZoned(initial.plannedAt) : { date: "", time: "09:00" }));
  const [refs, setRefs] = useState<ItemPhoto[] | null>(null);
  const [picker, setPicker] = useState(false);
  const [refsError, setRefsError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const status = saved.status;
  const readOnly = status === "publishing" || status === "published";
  const dirty = snapshot({ format, caption, ratio, itemId, media }) !== snapshot({ format: saved.format, caption: saved.caption, ratio: saved.cropRatio, itemId: saved.itemId, media: saved.media });
  const stats = captionStats(caption);
  const problems = postProblems({ format, caption, media: media.map(() => ({ kind: "image" as const })) });
  const username = connection.connected ? connection.username : PLACEHOLDER_USERNAME;
  const previewImages: PreviewImage[] = media.map((m) => ({ url: m.url, crop: m.crop }));
  const current = media[Math.min(selected, media.length - 1)];
  const scheduledFor = useMemo(() => zonedToUtc(slot.date, slot.time), [slot]);

  function apply(post: PostView) {
    setSaved(post);
    setFormat(post.format === "reel" ? "feed" : post.format);
    setCaption(post.caption);
    setRatio(post.cropRatio);
    setItemId(post.itemId);
    setMedia(post.media);
    setSelected((s) => Math.max(0, Math.min(s, post.media.length - 1)));
  }

  async function run<T extends Record<string, unknown>>(label: string, fn: () => Promise<T | null>): Promise<T | null> {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } finally {
      setBusy(null);
    }
  }

  async function save(quiet = false, next?: { format: PostFormat; caption: string; cropRatio: CropRatio; media: MediaView[] }): Promise<boolean> {
    const v = next ?? { format, caption, cropRatio: ratio, media };
    const res = await fetch(`/api/instagram/posts/${saved.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: v.format, caption: v.caption, cropRatio: v.cropRatio, itemId, media: v.media.map((m) => ({ id: m.id, crop: m.crop })) }),
    }).catch(() => null);
    const body = await readJson(res);
    if (!res?.ok) {
      setError(String(body.error ?? "Couldn't save."));
      return false;
    }
    apply(body.post as PostView);
    if (body.unscheduled) toast.info("Saved. The post is a draft again: schedule it again when it is ready.");
    else if (!quiet) toast.success("Saved");
    return true;
  }

  const ensureSaved = async () => (dirty ? save(true) : true);

  function changeRatio(next: CropRatio) {
    setRatio(next);
    setMedia((list) => list.map((m) => ({ ...m, crop: normalizeCrop(m.width, m.height, next, m.crop) })));
  }

  function setCrop(id: string, crop: Crop) {
    setMedia((list) => list.map((m) => (m.id === id ? { ...m, crop } : m)));
  }

  function move(index: number, by: number) {
    setMedia((list) => {
      const next = [...list];
      const [m] = next.splice(index, 1);
      next.splice(index + by, 0, m);
      return next;
    });
    setSelected(index + by);
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = [...files];
    await run("upload", async () => {
      if (!(await ensureSaved())) return null;
      const res = await fetch(`/api/instagram/posts/${saved.id}/media/upload-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: list.map((f) => ({ name: f.name, type: f.type, size: f.size })) }),
      }).catch(() => null);
      const body = await readJson(res);
      if (!res?.ok) {
        setError(String(body.error ?? "Couldn't start the upload."));
        return null;
      }
      const storage = createClient().storage.from(INSTAGRAM_BUCKET);
      const errors: string[] = [];
      for (const u of body.uploads as ({ index: number; path: string; token: string } | { index: number; error: string })[]) {
        const file = list[u.index];
        if ("error" in u) {
          errors.push(u.error);
          continue;
        }
        const put = await storage.uploadToSignedUrl(u.path, u.token, await file.arrayBuffer(), { contentType: file.type });
        if (put.error) {
          errors.push(`${file.name} couldn't be uploaded.`);
          continue;
        }
        const confirm = await fetch(`/api/instagram/posts/${saved.id}/media`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: u.path }),
        }).catch(() => null);
        const cb = await readJson(confirm);
        if (!confirm?.ok) errors.push(`${file.name}: ${String(cb.error ?? "couldn't be added.")}`);
        else {
          apply(cb.post as PostView);
          setSelected((cb.post as PostView).media.length - 1);
        }
      }
      if (errors.length) setError(errors.join(" "));
      return null;
    });
    if (fileInput.current) fileInput.current.value = "";
  }

  async function loadRefs() {
    if (!saved.itemId) return;
    setRefsError(null);
    const res = await fetch(`/api/items/${saved.itemId}/photos`, { cache: "no-store" }).catch(() => null);
    const body = await readJson(res);
    if (!res?.ok) {
      setRefsError(String(body.error ?? "Couldn't load the item's photos."));
      return;
    }
    setRefs(((body.photos as ItemPhoto[]) ?? []).filter((p) => p.status === "ready" && p.url));
  }

  async function addRef(photoId: string) {
    await run("ref", async () => {
      if (!(await ensureSaved())) return null;
      const res = await fetch(`/api/instagram/posts/${saved.id}/media`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId }),
      }).catch(() => null);
      const body = await readJson(res);
      if (!res?.ok) setError(String(body.error ?? "Couldn't add the photo."));
      else {
        apply(body.post as PostView);
        setSelected((body.post as PostView).media.length - 1);
      }
      return null;
    });
  }

  /** Copies picked saved photos ("item:<id>" or "post:<id>") into this post, in the order they were picked. */
  async function addSaved(refs: string[]) {
    setPicker(false);
    await run("saved", async () => {
      if (!(await ensureSaved())) return null;
      const errors: string[] = [];
      for (const ref of refs) {
        const [kind, id] = ref.split(":");
        const res = await fetch(`/api/instagram/posts/${saved.id}/media`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(kind === "item" ? { photoId: id } : { mediaId: id }),
        }).catch(() => null);
        const body = await readJson(res);
        if (!res?.ok) errors.push(String(body.error ?? "A photo couldn't be added."));
        else apply(body.post as PostView);
      }
      if (errors.length) setError([...new Set(errors)].join(" "));
      else toast.success(refs.length === 1 ? "Photo added" : `${refs.length} photos added`);
      return null;
    });
  }

  /** Applies the AI's proposal: removes the photos the person ticked, then caption, order, shape and framing, and saves. */
  async function applyAi(p: AiPost, nextCaption: string, remove: string[]): Promise<boolean> {
    const done = await run("ai-apply", async () => {
      if (!(await ensureSaved())) return null;
      let current = media;
      for (const id of remove) {
        const res = await fetch(`/api/instagram/posts/${saved.id}/media/${id}`, { method: "DELETE" }).catch(() => null);
        const body = await readJson(res);
        if (res?.ok) current = (body.post as PostView).media;
      }
      const byId = new Map(current.map((m) => [m.id, m]));
      const ordered = p.photos
        .filter((x) => byId.has(x.mediaId))
        .map((x) => {
          const m = byId.get(x.mediaId)!;
          return { ...m, crop: cropAround(m.width, m.height, p.ratio, 1, x.focusX, x.focusY) };
        });
      const rest = current.filter((m) => !p.photos.some((x) => x.mediaId === m.id)).map((m) => ({ ...m, crop: normalizeCrop(m.width, m.height, p.ratio, m.crop) }));
      const nextMedia = [...ordered, ...rest];
      const nextFormat: PostFormat = nextMedia.length > 1 ? "carousel" : "feed";
      const ok = await save(true, { format: nextFormat, caption: nextCaption || caption, cropRatio: p.ratio, media: nextMedia });
      if (!ok) return null;
      setSelected(0);
      toast.success("Post built. Check the previews, then schedule it.");
      return { ok: true };
    });
    return Boolean(done);
  }

  async function removeMedia(id: string) {
    await run("remove", async () => {
      if (!(await ensureSaved())) return null;
      const res = await fetch(`/api/instagram/posts/${saved.id}/media/${id}`, { method: "DELETE" }).catch(() => null);
      const body = await readJson(res);
      if (!res?.ok) setError(String(body.error ?? "Couldn't remove the photo."));
      else apply(body.post as PostView);
      return null;
    });
  }

  async function openDialog(kind: Dialog["kind"]) {
    await run(kind, async () => {
      if (!(await ensureSaved())) return null;
      const res = await fetch(`/api/instagram/posts/${saved.id}/prepare`, { method: "POST" }).catch(() => null);
      const body = await readJson(res);
      if (!res?.ok) {
        setError(String(body.error ?? "Couldn't prepare the photos."));
        return null;
      }
      const ps = (body.problems as string[]) ?? [];
      if (ps.length) {
        setError(ps.join(" "));
        return null;
      }
      setDialog({ kind, hash: String(body.hash), images: (body.images as (string | null)[]) ?? [] });
      return null;
    });
  }

  async function confirmSchedule() {
    if (!dialog) return;
    await run("confirm", async () => {
      const res = await fetch(`/api/instagram/posts/${saved.id}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...slot, hash: dialog.hash }),
      }).catch(() => null);
      const body = await readJson(res);
      if (!res?.ok) {
        setError(String(body.error ?? "Couldn't schedule the post."));
        setDialog(null);
        return null;
      }
      apply(body.post as PostView);
      setDialog(null);
      toast.success("Scheduled");
      router.refresh();
      return null;
    });
  }

  async function confirmPublish() {
    if (!dialog) return;
    await run("confirm", async () => {
      const res = await fetch(`/api/instagram/posts/${saved.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hash: dialog.hash }),
      }).catch(() => null);
      const body = await readJson(res);
      setDialog(null);
      if (body.post) apply(body.post as PostView);
      if (res?.ok && body.ok) toast.success("Published to Instagram");
      else setError(String(body.error ?? "Publishing failed."));
      router.refresh();
      return null;
    });
  }

  /** Puts the draft on a day of the planner (nothing is approved or posted), or takes it off. */
  async function savePlan(clear = false) {
    await run("plan", async () => {
      const res = await fetch(`/api/instagram/posts/${saved.id}/plan`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(clear ? { clear: true } : plan),
      }).catch(() => null);
      const body = await readJson(res);
      if (!res?.ok) {
        setError(String(body.error ?? "Couldn't save the day."));
        return null;
      }
      const post = body.post as PostView;
      setSaved((s) => ({ ...s, plannedAt: post.plannedAt }));
      if (clear) setPlan({ date: "", time: "09:00" });
      else if (post.plannedAt && Date.parse(post.plannedAt) > Date.now() + 60_000) setSlot(utcToZoned(post.plannedAt));
      setError(null);
      toast.success(clear ? "Taken off the plan" : "Planned");
      router.refresh();
      return null;
    });
  }

  async function unschedule() {
    await run("unschedule", async () => {
      const res = await fetch(`/api/instagram/posts/${saved.id}/schedule`, { method: "DELETE" }).catch(() => null);
      const body = await readJson(res);
      if (!res?.ok) setError(String(body.error ?? "Couldn't unschedule."));
      else {
        apply(body.post as PostView);
        toast.success("Unscheduled. It is a draft again.");
      }
      return null;
    });
  }

  async function remove() {
    await run("delete", async () => {
      const res = await fetch(`/api/instagram/posts/${saved.id}`, { method: "DELETE" }).catch(() => null);
      const body = await readJson(res);
      if (!res?.ok) {
        setError(String(body.error ?? "Couldn't delete the post."));
        return null;
      }
      router.push("/instagram");
      return null;
    });
  }

  async function openDesigner(mediaId?: string) {
    await run("design", async () => {
      if (!readOnly && !(await ensureSaved())) return null;
      router.push(`/instagram/${saved.id}/design${mediaId ? `?media=${mediaId}` : ""}`);
      return null;
    });
  }

  const exportUrl = (file?: string) => `/api/instagram/posts/${saved.id}/export${file ? `?file=${file}` : ""}`;

  /** Saves first (the download is rendered from what is saved), then lets the browser download the file. */
  async function downloadFile(file?: string) {
    await run(file ? `dl:${file}` : "dl", async () => {
      if (!readOnly && !(await ensureSaved())) return null;
      const res = await fetch(exportUrl(file)).catch(() => null);
      if (!res?.ok) {
        const body = await readJson(res);
        setError(String(body.error ?? "Couldn't prepare the download."));
        return null;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "instagram-post";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      return null;
    });
  }

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(caption);
      toast.success("Caption copied");
    } catch {
      setError("Couldn't copy. Select the caption and copy it by hand.");
    }
  }

  /** Phones: the share sheet (Instagram among the apps) with the finished slides. The caption goes to the clipboard. */
  const canShareFiles = useSyncExternalStore(
    noSubscribe,
    () => typeof navigator.canShare === "function",
    () => false,
  );
  async function share() {
    await run("share", async () => {
      if (!readOnly && !(await ensureSaved())) return null;
      const files: File[] = [];
      for (let i = 0; i < media.length; i++) {
        const res = await fetch(exportUrl(String(i + 1))).catch(() => null);
        if (!res?.ok) {
          setError("Couldn't prepare the photos to share.");
          return null;
        }
        files.push(new File([await res.blob()], `${String(i + 1).padStart(2, "0")}.jpg`, { type: "image/jpeg" }));
      }
      if (!navigator.canShare?.({ files })) {
        setError("This browser can't share photos to apps. Use Download instead.");
        return null;
      }
      await navigator.clipboard.writeText(caption).catch(() => null);
      try {
        await navigator.share({ files });
        toast.info("Caption copied: paste it in Instagram.");
      } catch {
        // Cancelled.
      }
      return null;
    });
  }

  const canSend = connection.connected && !readOnly && problems.length === 0 && media.length > 0;
  const sendBlocker = !connection.connected
    ? `Instagram isn't connected: ${connection.reason ?? "see Settings"}`
    : problems.length
      ? problems[0]
      : null;
  const nextCheck = formatTeamDateTime(nextDailyCheck(new Date()));

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] xl:gap-12" data-testid="composer" data-post-id={saved.id}>
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center gap-3">
          <PostStatusChip status={status} />
          {dirty && !readOnly ? (
            <span className="text-[0.8125rem] text-warn" data-testid="unsaved">
              Unsaved changes
            </span>
          ) : null}
          {saved.createdByName ? <span className="text-[0.8125rem] text-muted">Started by {saved.createdByName}</span> : null}
        </div>

        {status === "scheduled" && saved.scheduledAt ? (
          <Banner tone="info" role="status">
            <span data-testid="scheduled-note">
              Scheduled for {formatTeamDateTime(saved.scheduledAt)}
              {saved.scheduledByName ? `, approved by ${saved.scheduledByName}` : ""}. {goesOutNote(new Date(saved.scheduledAt), scheduling.everyMinutes)} Changing
              the photos, crop or caption makes it a draft again.
            </span>
          </Banner>
        ) : null}
        {(status === "draft" || status === "failed") && saved.plannedAt ? (
          <Banner tone="info" role="status">
            <span data-testid="planned-note">
              Planned for {formatTeamDateTime(saved.plannedAt)}. Nothing goes out until someone presses Schedule and approves it.
            </span>
          </Banner>
        ) : null}
        {status === "publishing" ? (
          <Banner tone="warn" role="status">
            This post is being published right now. Reload in a minute to see the result.
          </Banner>
        ) : null}
        {status === "published" ? (
          <Banner tone="ok" role="status">
            <span data-testid="published-note">
              Published {saved.publishedAt ? formatTeamDateTime(saved.publishedAt) : ""}
              {saved.publishedVia === "schedule" ? " on schedule" : saved.publishedByName ? ` by ${saved.publishedByName}` : ""}.{" "}
              {saved.permalink ? (
                <a href={saved.permalink} target="_blank" rel="noopener noreferrer" className="btn-link">
                  Open on Instagram <ExternalIcon size={14} />
                </a>
              ) : null}{" "}
              To change or remove it, use the Instagram app.
            </span>
          </Banner>
        ) : null}
        {status === "failed" && saved.error ? (
          <Banner tone="error" role="alert">
            <span data-testid="failed-note">{saved.error}</span>
          </Banner>
        ) : null}
        {!connection.connected ? (
          <Banner tone="warn" role="status">
            <span data-testid="not-connected">
              Instagram isn&apos;t connected: {connection.reason} You can still draft and preview; scheduling and publishing need the connection.
            </span>
          </Banner>
        ) : null}
        {error ? (
          <Banner tone="error" role="alert">
            <span data-testid="composer-error">{error}</span>
          </Banner>
        ) : null}

        <fieldset disabled={readOnly || busy !== null} className="min-w-0 space-y-6">
          {!readOnly ? (
            <AiBuildPanel
              postId={saved.id}
              media={media}
              busy={busy}
              disabled={busy !== null}
              onChooseSaved={() => setPicker(true)}
              onApply={applyAi}
            />
          ) : null}
          <section className="card p-5 sm:p-6" aria-labelledby="format-h">
            <h2 id="format-h" className="panel-title mb-3">
              Format
            </h2>
            <div className="seg" role="radiogroup" aria-label="Format">
              {(["feed", "carousel"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={format === f}
                  className="seg-item"
                  onClick={() => setFormat(f)}
                  data-testid={`format-${f}`}
                >
                  {f === "feed" ? "Feed photo" : `Carousel (up to ${MAX_CAROUSEL})`}
                </button>
              ))}
              <span className="seg-item cursor-not-allowed opacity-50" title="Reels come later">
                Reel (later)
              </span>
            </div>
          </section>

          <section className="card p-5 sm:p-6" aria-labelledby="photos-h">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="photos-h" className="panel-title">
                Photos <span className="text-muted tabular-nums">({media.length}/{maxMedia(format)})</span>
              </h2>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="sr-only"
                  id="ig-upload"
                  data-testid="ig-upload"
                  onChange={(e) => upload(e.target.files)}
                />
                <label htmlFor="ig-upload" className={`btn-secondary btn-sm cursor-pointer ${readOnly ? "pointer-events-none opacity-50" : ""}`}>
                  <UploadIcon size={15} />
                  {busy === "upload" ? "Uploading…" : "Upload photos"}
                </label>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => openDesigner()}
                  disabled={media.length >= MAX_CAROUSEL}
                  data-testid="ig-design-open"
                >
                  <SparkIcon size={15} />
                  {busy === "design" ? "Opening…" : "Design a slide"}
                </button>
                <button type="button" className="btn-secondary btn-sm" onClick={() => setPicker(true)} disabled={media.length >= MAX_CAROUSEL} data-testid="ig-saved-open">
                  <ImageIcon size={15} />
                  {busy === "saved" ? "Adding…" : "Choose saved photos"}
                </button>
                {saved.itemId ? (
                  <button type="button" className="btn-ghost btn-sm" onClick={loadRefs} data-testid="ig-refs-open">
                    <ImageIcon size={15} />
                    From the item&apos;s references
                  </button>
                ) : null}
              </div>
            </div>
            <p className="hint -mt-1 mb-3">
              JPG, PNG or WebP, up to 15 MB each. The hub crops and converts them to the JPEG Instagram needs. Or design a slide with
              layouts, text, brand fonts and colours.
            </p>

            {refs !== null || refsError ? (
              <div className="well mb-4 p-3" data-testid="ig-refs">
                {refsError ? <p className="text-sm text-bad">{refsError}</p> : null}
                {refs && refs.length === 0 ? <p className="text-sm text-muted">This item has no reference photos yet.</p> : null}
                {refs && refs.length ? (
                  <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {refs.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          className="group relative block aspect-square w-full overflow-hidden rounded-sm border border-line"
                          onClick={() => addRef(p.id)}
                          aria-label={`Add ${p.caption || "this reference photo"}`}
                          data-testid="ig-ref"
                        >
                          <img src={p.url ?? ""} alt="" className="h-full w-full object-cover" />
                          <span className="absolute inset-x-0 bottom-0 bg-scrim px-1.5 py-1 text-[0.6875rem] text-fg opacity-0 group-hover:opacity-100">Add</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {media.length ? (
              <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Photos in order" data-testid="ig-media-list">
                {media.map((m, i) => (
                  <li key={m.id} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelected(i)}
                      aria-pressed={i === selected}
                      aria-label={`Photo ${i + 1}`}
                      className={`relative block h-24 w-24 overflow-hidden rounded-sm border-2 ${i === selected ? "border-brand-hi" : "border-line"}`}
                      data-testid="ig-media"
                    >
                      <img src={m.url ?? ""} alt="" className="h-full w-full object-cover" />
                      <span className="absolute top-1 left-1 rounded-full bg-scrim px-1.5 text-[0.6875rem] font-semibold tabular-nums">{i + 1}</span>
                      {m.designed ? (
                        <span className="absolute right-1 bottom-1 rounded-full bg-scrim p-1" title="Made in the designer" aria-hidden>
                          <SparkIcon size={11} />
                        </span>
                      ) : null}
                    </button>
                    <div className="mt-1 flex w-24 justify-center">
                      <button type="button" className="btn-quiet h-7 w-6 px-0" aria-label={`Move photo ${i + 1} earlier`} disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowLeftIcon size={13} />
                      </button>
                      {m.designed ? (
                        <button type="button" className="btn-quiet h-7 w-6 px-0" aria-label={`Edit the design of photo ${i + 1}`} title="Edit design" onClick={() => openDesigner(m.id)} data-testid="ig-media-design">
                          <PencilIcon size={13} />
                        </button>
                      ) : null}
                      <button type="button" className="btn-quiet h-7 w-6 px-0" aria-label={`Remove photo ${i + 1}`} onClick={() => removeMedia(m.id)} data-testid="ig-media-remove">
                        <TrashIcon size={13} />
                      </button>
                      <button type="button" className="btn-quiet h-7 w-6 px-0" aria-label={`Move photo ${i + 1} later`} disabled={i === media.length - 1} onClick={() => move(i, 1)}>
                        <ArrowRightIcon size={13} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-state py-8">
                <span className="empty-icon" aria-hidden>
                  <ImageIcon size={20} />
                </span>
                <p className="empty-title">No photos yet</p>
                <p className="empty-text">Upload a photo{saved.itemId ? " or pick one of the item's references" : ""} to start.</p>
              </div>
            )}
          </section>

          <section className="card p-5 sm:p-6" aria-labelledby="crop-h">
            <h2 id="crop-h" className="panel-title mb-3">
              Crop
            </h2>
            <div className="seg mb-4 flex-wrap" role="radiogroup" aria-label="Crop ratio">
              {CROP_RATIOS.map((r) => (
                <button key={r} type="button" role="radio" aria-checked={ratio === r} className="seg-item" onClick={() => changeRatio(r)} data-testid={`ratio-${r}`}>
                  {RATIO_LABEL[r]}
                </button>
              ))}
            </div>
            {format === "carousel" ? <p className="hint -mt-2 mb-3">Every photo in a carousel uses the same ratio: Instagram crops them all to the first one&apos;s.</p> : null}
            {current?.designed && Math.abs(current.width / current.height - RATIO_VALUE[ratio]) > 0.01 ? (
              <p className="hint -mt-1 mb-3 text-warn" data-testid="design-ratio-note">
                This slide was designed for another shape, so it is being cropped.{" "}
                <button type="button" className="btn-link" onClick={() => openDesigner(current.id)}>
                  Open it in the designer
                </button>{" "}
                and update it to lay it out for {RATIO_LABEL[ratio]}.
              </p>
            ) : null}
            {current ? (
              <CropEditor
                key={current.id}
                url={current.url}
                width={current.width}
                height={current.height}
                ratio={ratio}
                crop={current.crop}
                onChange={(c) => setCrop(current.id, c)}
                disabled={readOnly}
              />
            ) : (
              <p className="text-sm text-muted">Add a photo to choose its crop.</p>
            )}
          </section>

          <section className="card p-5 sm:p-6" aria-labelledby="caption-h">
            <label id="caption-h" htmlFor="ig-caption" className="panel-title mb-3 block">
              Caption
            </label>
            <textarea
              id="ig-caption"
              className="field min-h-40"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write the caption. Hashtags and @ tags count towards Instagram's limits."
              data-testid="ig-caption"
            />
            <p className="hint flex flex-wrap gap-x-4 gap-y-1 tabular-nums" data-testid="caption-counts" aria-live="polite">
              <span className={stats.length > MAX_CAPTION ? "text-bad" : ""} data-testid="caption-count">
                {stats.length.toLocaleString("en-US")} / {MAX_CAPTION.toLocaleString("en-US")} characters
              </span>
              <span className={stats.hashtags > MAX_HASHTAGS ? "text-bad" : ""} data-testid="hashtag-count">
                {stats.hashtags} / {MAX_HASHTAGS} hashtags
              </span>
              <span className={stats.mentions > MAX_MENTIONS ? "text-bad" : ""}>
                {stats.mentions} / {MAX_MENTIONS} @ tags
              </span>
            </p>
            {stats.problems.length ? <p className="mt-2 text-sm text-bad">{stats.problems.join(" ")}</p> : null}
          </section>

          <section className="card p-5 sm:p-6">
            <label htmlFor="ig-item" className="panel-title mb-3 block">
              Linked marketing item <span className="text-muted">(optional)</span>
            </label>
            <select id="ig-item" className="field" value={itemId ?? ""} onChange={(e) => setItemId(e.target.value || null)} data-testid="ig-item">
              <option value="">No item</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                </option>
              ))}
            </select>
            {saved.itemId && saved.itemTitle ? (
              <p className="hint">
                <Link href={`/items/${saved.itemId}`} className="btn-link text-[0.8125rem]">
                  Open {saved.itemTitle}
                </Link>
              </p>
            ) : null}
          </section>
        </fieldset>

        {!readOnly ? (
          <section className="card p-5 sm:p-6" aria-labelledby="send-h" data-testid="send-panel">
            <h2 id="send-h" className="panel-title mb-3">
              Save, schedule or publish
            </h2>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn-secondary" disabled={busy !== null || !dirty} onClick={() => run("save", async () => (await save(), null))} data-testid="ig-save">
                {busy === "save" ? "Saving…" : "Save draft"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy !== null || !canSend || !scheduling.ready}
                onClick={() => openDialog("schedule")}
                data-testid="ig-schedule"
              >
                <CalendarIcon size={16} />
                {busy === "schedule" ? "Preparing…" : status === "scheduled" ? "Reschedule…" : "Schedule…"}
              </button>
              <button type="button" className="btn-primary" disabled={busy !== null || !canSend} onClick={() => openDialog("publish")} data-testid="ig-publish">
                {busy === "publish" ? "Preparing…" : "Publish now…"}
              </button>
              {status === "scheduled" ? (
                <button type="button" className="btn-ghost" disabled={busy !== null} onClick={unschedule} data-testid="ig-unschedule">
                  Unschedule
                </button>
              ) : null}
              {status === "draft" || status === "failed" ? (
                <button type="button" className="btn-quiet ml-auto" disabled={busy !== null} onClick={remove} data-testid="ig-delete">
                  <TrashIcon size={15} />
                  Delete
                </button>
              ) : null}
            </div>
            {sendBlocker ? <p className="hint" data-testid="send-blocker">{sendBlocker}</p> : null}
            {status === "draft" || status === "failed" ? (
              <div className="mt-5 border-t border-line pt-4" data-testid="plan-row">
                <p className="label">Plan it for a day</p>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="block">
                    <span className="sr-only">Planned date</span>
                    <input type="date" className="field" value={plan.date} onChange={(e) => setPlan({ ...plan, date: e.target.value })} data-testid="plan-date" />
                  </label>
                  <label className="block">
                    <span className="sr-only">Planned time (Los Angeles)</span>
                    <input type="time" className="field" value={plan.time} onChange={(e) => setPlan({ ...plan, time: e.target.value })} data-testid="plan-time" />
                  </label>
                  <button type="button" className="btn-secondary" disabled={busy !== null || !plan.date || !plan.time} onClick={() => savePlan()} data-testid="plan-save">
                    {busy === "plan" ? "Saving…" : saved.plannedAt ? "Move" : "Put on the plan"}
                  </button>
                  {saved.plannedAt ? (
                    <button type="button" className="btn-quiet" disabled={busy !== null} onClick={() => savePlan(true)} data-testid="plan-clear">
                      Take off the plan
                    </button>
                  ) : null}
                </div>
                <p className="hint">
                  Shows the draft on the <Link href="/instagram/plan" className="btn-link">Plan</Link> calendar so the team can see what&apos;s coming. Los Angeles time.
                </p>
              </div>
            ) : null}
            {!scheduling.ready ? (
              <p className="hint" data-testid="schedule-off">
                Scheduling is off: {scheduling.missing.join(" and ")} {scheduling.missing.length > 1 ? "aren't" : "isn't"} set in Vercel. Publish now still works.
              </p>
            ) : (
              <p className="hint" data-testid="cadence-note">
                {scheduling.everyMinutes
                  ? `Scheduled posts go out automatically within ${withinPhrase(scheduling.everyMinutes)} of their time.`
                  : `Scheduled posts go out at the next daily check after their time (next: ${nextCheck}, give or take an hour). Turn on on-time publishing on the Plan page to post at the exact time.`}
                {scheduling.stale ? " On-time publishing is on but hasn't checked in lately: see the Plan page." : ""}
              </p>
            )}
            {connection.connected && connection.quota ? (
              <p className="hint" data-testid="quota-note">
                @{connection.username}: {connection.quota.used} of {connection.quota.total} API posts used in the last {connection.quota.windowHours} hours.
              </p>
            ) : null}
          </section>
        ) : null}

        <section className="card p-5 sm:p-6" aria-labelledby="export-h" data-testid="export-panel">
          <h2 id="export-h" className="panel-title mb-1">
            Download for Instagram
          </h2>
          <p className="hint mt-0 mb-4">
            The exact files Publish would send: {media.length > 1 ? `${media.length} slides` : "the photo"} as JPEG at {exportSizeLabel(ratio)} ({RATIO_LABEL[ratio]}),
            in order, plus the caption. Hand them to a partner, or post them from the Instagram app.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-primary" disabled={busy !== null || media.length === 0} onClick={() => downloadFile()} data-testid="export-zip">
              <DownloadIcon size={16} />
              {busy === "dl" ? "Preparing…" : media.length > 1 ? "Download all (.zip)" : "Download (.zip)"}
            </button>
            <button type="button" className="btn-secondary" disabled={busy !== null || !caption} onClick={copyCaption} data-testid="export-copy-caption">
              <CopyIcon size={15} />
              Copy caption
            </button>
            {canShareFiles ? (
              <button type="button" className="btn-secondary sm:hidden" disabled={busy !== null || media.length === 0} onClick={share} data-testid="export-share">
                <SendIcon size={15} />
                {busy === "share" ? "Preparing…" : "Share to Instagram…"}
              </button>
            ) : null}
          </div>
          {media.length ? (
            <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]" aria-label="Single files" data-testid="export-files">
              {media.map((m, i) => (
                <li key={m.id}>
                  <button type="button" className="btn-link" disabled={busy !== null} onClick={() => downloadFile(String(i + 1))} data-testid="export-file">
                    {String(i + 1).padStart(2, "0")}.jpg
                  </button>
                </li>
              ))}
              <li>
                <button type="button" className="btn-link" disabled={busy !== null || !caption} onClick={() => downloadFile("caption")}>
                  caption.txt
                </button>
              </li>
            </ul>
          ) : null}
          {dirty && !readOnly ? <p className="hint">Downloading saves your changes first.</p> : null}
        </section>
      </div>

      <aside className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:self-start" aria-label="Preview">
        <div>
          <p className="eyebrow mb-3">Feed preview</p>
          <FeedPreview username={username} pictureUrl={connection.pictureUrl} ratio={ratio} images={previewImages} caption={caption} />
        </div>
        <div>
          <p className="eyebrow mb-3">Profile grid</p>
          <GridPreview username={username} pictureUrl={connection.pictureUrl} ratio={ratio} image={previewImages[0] ?? null} carousel={format === "carousel" && media.length > 1} />
        </div>
      </aside>

      <SavedPhotosPicker open={picker} postId={saved.id} room={Math.max(0, MAX_CAROUSEL - media.length)} onClose={() => setPicker(false)} onAdd={addSaved} />
      <Modal
        open={dialog !== null}
        onClose={() => busy === null && setDialog(null)}
        dismissible={busy === null}
        wide
        testId={dialog?.kind === "schedule" ? "schedule-dialog" : "publish-dialog"}
        title={dialog?.kind === "schedule" ? "Schedule this post" : "Publish to Instagram now?"}
        description={
          dialog?.kind === "schedule"
            ? "These are the exact images Instagram will get, with this caption. Scheduling records you as the approver."
            : `This posts publicly to @${username} straight away. It can't be undone from the hub: to remove it later, delete it in the Instagram app.`
        }
        footer={
          <div className="flex flex-wrap items-center justify-end gap-3">
            <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => setDialog(null)}>
              Cancel
            </button>
            {dialog?.kind === "schedule" ? (
              <button type="button" className="btn-primary" disabled={busy !== null || !scheduledFor} onClick={confirmSchedule} data-testid="confirm-schedule">
                {busy === "confirm" ? "Scheduling…" : scheduledFor ? `Schedule for ${formatTeamDateTime(scheduledFor)}` : "Schedule"}
              </button>
            ) : (
              <button type="button" className="btn-primary" disabled={busy !== null} onClick={confirmPublish} data-testid="confirm-publish">
                {busy === "confirm" ? "Publishing… keep this page open" : "Publish to Instagram"}
              </button>
            )}
          </div>
        }
      >
        {dialog ? (
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="space-y-4">
              {dialog.kind === "schedule" ? (
                <div className="space-y-3" data-testid="schedule-picker">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="label">Date</span>
                      <input type="date" className="field" value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} data-testid="schedule-date" />
                    </label>
                    <label className="block">
                      <span className="label">Time (Los Angeles)</span>
                      <input type="time" className="field" value={slot.time} onChange={(e) => setSlot({ ...slot, time: e.target.value })} data-testid="schedule-time" />
                    </label>
                  </div>
                  <p className="hint" data-testid="goes-out-note">
                    {scheduledFor
                      ? goesOutNote(scheduledFor, scheduling.everyMinutes)
                      : "That time doesn't exist in Los Angeles (the clocks skip it). Choose another."}
                  </p>
                </div>
              ) : (
                <div className="space-y-2 text-[0.875rem] leading-relaxed text-fg-2">
                  {saved.publishRequestedAt ? (
                    <Banner tone="warn">
                      <span data-testid="maybe-posted-warning">
                        An earlier attempt may already have posted this. Check @{username} on Instagram first, or it may appear twice.
                      </span>
                    </Banner>
                  ) : null}
                  <p>
                    Format: {format === "carousel" ? `carousel of ${media.length}` : "feed photo"}, {RATIO_LABEL[ratio]}.
                  </p>
                  {connection.quota ? (
                    <p>
                      {connection.quota.used} of {connection.quota.total} API posts used in the last {connection.quota.windowHours} hours.
                    </p>
                  ) : null}
                </div>
              )}
              <GridPreview
                username={username}
                pictureUrl={connection.pictureUrl}
                ratio={ratio}
                image={dialog.images[0] ? { url: dialog.images[0], crop: null } : null}
                carousel={format === "carousel" && media.length > 1}
                testId="dialog-grid-preview"
              />
            </div>
            <FeedPreview
              username={username}
              pictureUrl={connection.pictureUrl}
              ratio={ratio}
              images={dialog.images.map((url) => ({ url, crop: null }))}
              caption={caption}
              testId="dialog-feed-preview"
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
