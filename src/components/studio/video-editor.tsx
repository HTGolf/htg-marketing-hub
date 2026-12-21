"use client";
import Link from "next/link";
import { useState, useRef, useEffect, useEffectEvent } from "react";
import { DownloadIcon, FilmIcon, PlusIcon, SearchIcon, UploadIcon } from "@/components/ui/icons";
import { localDraft, importClip } from "@/lib/studio/project";
import { sizes, draw, split, lengthOf, type Clip, type Ratio } from "@/lib/studio/timeline";

const seconds = (value: number) => value.toFixed(2) + "s";
const formats = Object.keys(sizes) as Ratio[];

export function VideoEditor({
  plan,
  draftKey,
}: {
  plan: { id: string; title: string; idea: string } | null;
  draftKey: string;
}) {
  const [clips, setClips] = useState<Clip[]>([]);
  const [ratio, setRatio] = useState<Ratio>("9:16");
  const [index, select] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, play] = useState(false);
  const [message, report] = useState("");
  const [busy, setBusy] = useState(true);
  const [dirty, mark] = useState(false);
  const [saved, setSaved] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const media = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const clip = clips[index];
  const file = clip?.file;
  const [width, height] = sizes[ratio];
  const total = lengthOf(clips);
  const cursor = lengthOf(clips.slice(0, index)) + (clip ? time - clip.start : 0);

  useEffect(() => {
    let active = true;
    localDraft(draftKey)
      .then((project) => {
        if (!active || !project) return;
        setClips(project.clips);
        setRatio(project.ratio);
        setTime(project.clips[0]?.start ?? 0);
        setSaved(true);
        report("Opened the saved cut from this browser.");
      })
      .catch(() => {
        if (active) report("Browser storage unavailable. Export before leaving.");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
      controller.current?.abort();
    };
  }, [draftKey]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function jump(i: number, t = clips[i]?.start ?? 0, run = false, destination = clips[i]) {
    play(run);
    select(i);
    setTime(t);
    const el = media.current;
    if (el instanceof HTMLVideoElement && destination?.file === file) el.currentTime = t;
  }
  function change(next: Clip[], i = index, t = next[i]?.start ?? 0) {
    setClips(next);
    mark(true);
    report("");
    jump(i, t, false, next[i]);
  }
  function update(patch: Partial<Clip>) {
    const next = { ...clip, ...patch };
    change(
      clips.map((c, i) => (i === index ? next : c)),
      index,
      Math.max(next.start, Math.min(time, next.end)),
    );
  }
  const redraw = useEffectEvent(() => {
    if (canvas.current && media.current && clip) draw(canvas.current, media.current, clip);
  });
  const position = useEffectEvent(() => time);
  const advance = useEffectEvent(() => {
    if (index + 1 < clips.length) jump(index + 1, clips[index + 1].start, true);
    else jump(0, clips[0].start);
  });
  useEffect(() => {
    if (!file) return;
    const el = file.type.startsWith("image/") ? new Image() : document.createElement("video");
    const url = URL.createObjectURL(file);
    media.current = el;
    if (el instanceof HTMLVideoElement) {
      el.playsInline = true;
      el.preload = "auto";
      el.currentTime = position();
      el.onloadeddata = () => {
        el.currentTime = position();
        redraw();
      };
      el.onseeked = () => redraw();
    } else el.onload = () => redraw();
    el.onerror = () => {
      play(false);
      report("Unable to preview " + file.name);
    };
    el.src = url;
    return () => {
      media.current = null;
      el.onerror = null;
      el.onload = null;
      if (el instanceof HTMLVideoElement) {
        el.pause();
        el.onloadeddata = null;
        el.onseeked = null;
      }
      el.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [file]);
  useEffect(() => {
    redraw();
  }, [clip, ratio]);
  useEffect(() => {
    const el = media.current;
    if (!clip || !el) return;
    const video = el instanceof HTMLVideoElement ? el : null;
    if (el instanceof HTMLVideoElement) el.muted = clip.muted;
    if (!playing) {
      video?.pause();
      return;
    }
    let active = true;
    video?.play().catch(() => {
      if (active) {
        play(false);
        report("Playback paused. Press Play to resume.");
      }
    });
    const start = performance.now(),
      offset = position();
    let raf = 0;
    function tick() {
      if (video && (video.readyState < 2 || video.seeking)) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const t = video ? video.currentTime : offset + (performance.now() - start) / 1000;
      if (t >= clip.end || video?.ended) {
        advance();
        return;
      }
      setTime(t);
      redraw();
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(raf);
      video?.pause();
    };
  }, [playing, clip]);

  async function add(files: File[]) {
    if (!files.length || busy) return;
    play(false);
    setBusy(true);
    report("Reading media…");
    const added: Clip[] = [],
      errors: string[] = [];
    for (const f of files) {
      try {
        added.push(await importClip(f));
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "Cannot open " + f.name);
      }
    }
    if (added.length) change([...clips, ...added], clips.length, 0);
    report(errors.join(" "));
    setBusy(false);
  }
  async function save(remove = false) {
    if (remove && !confirm("Forget the saved copy in this browser? Your current timeline will stay open.")) return;
    setBusy(true);
    try {
      await localDraft(draftKey, remove ? null : { clips, ratio });
      setSaved(!remove);
      mark(remove && !!clips.length);
      report(remove ? "Saved copy removed." : "Cut and source files saved in this browser.");
    } catch {
      report("Could not write to local storage. Check free space and export before leaving.");
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    play(false);
    setBusy(true);
    setProgress(0);
    report("");
    const abort = new AbortController();
    controller.current = abort;
    try {
      const { render } = await import("@/lib/studio/render");
      const { blob, ext } = await render({ clips, ratio }, abort.signal, setProgress);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = (plan?.title || "HTG studio").replace(/[^a-zA-Z0-9 _-]/g, "").slice(0, 90) + "." + ext;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      report("Exported " + ext.toUpperCase() + " · " + width + " × " + height + " · 30 fps");
    } catch (e) {
      report(
        abort.signal.aborted
          ? "Export cancelled."
          : e instanceof Error
            ? e.message
            : "Export failed. Try Chrome or Edge.",
      );
    } finally {
      setBusy(false);
      setProgress(null);
      controller.current = null;
    }
  }
  function move(delta: number) {
    const next = clips.slice();
    next.splice(index, 1);
    next.splice(index + delta, 0, clip);
    change(next, index + delta, time);
  }
  const upload = (
    <button className="btn-primary" onClick={() => picker.current?.click()}>
      <UploadIcon />
      Import media
    </button>
  );
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">Content studio</p>
          <h1 className="page-title">Video editor</h1>
        </div>
        <Link
          href="/studio/competitors"
          onNavigate={(e) => {
            if ((dirty || busy) && !confirm("Leave the editor? Unsaved changes and active exports will be lost."))
              e.preventDefault();
          }}
          className="btn-secondary"
        >
          <SearchIcon />
          Competitor research
        </Link>
      </header>
      {plan && (
        <details className="card p-4 text-sm">
          <summary className="cursor-pointer font-semibold">Shoot plan · {plan.title}</summary>
          <p className="my-3 whitespace-pre-line text-fg-2">{plan.idea}</p>
          <Link className="btn-link" href={"/items/" + plan.id}>
            Open item
          </Link>
        </details>
      )}
      {message && (
        <p className="text-sm text-fg-2" role="status">
          {message}
        </p>
      )}
      {progress !== null && (
        <div className="flex items-center gap-3 text-sm">
          Rendering {progress}%<progress max={100} value={progress} className="flex-1 accent-brand" />
          <button className="btn-ghost btn-sm" onClick={() => controller.current?.abort()}>
            Cancel
          </button>
        </div>
      )}
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept="video/*,image/png,image/jpeg,image/webp"
          aria-label="Import media files"
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <div className="card grid min-w-0 overflow-hidden lg:grid-cols-[minmax(0,1fr)_330px]">
          <div className="flex min-w-0 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
              <div className="flex gap-1">
                {formats.map((r) => (
                  <button
                    key={r}
                    aria-pressed={ratio === r}
                    className={ratio === r ? "btn-secondary btn-sm" : "btn-quiet btn-sm"}
                    onClick={() => {
                      setRatio(r);
                      if (clip) mark(true);
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <span className="font-mono text-xs text-muted">
                {width} × {height}
              </span>
            </div>
            <div
              className="relative grid min-h-[350px] flex-1 place-items-center bg-sunken p-4"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void add(Array.from(e.dataTransfer.files));
              }}
            >
              {clip ? (
                <canvas
                  aria-label="Video preview"
                  ref={canvas}
                  width={width}
                  height={height}
                  className="max-h-[52vh] w-auto max-w-full shadow-panel"
                />
              ) : (
                <div className="flex w-full max-w-md flex-col items-center rounded-xl border border-dashed border-line-bright px-5 py-12 text-center">
                  <FilmIcon size={38} className="mb-4 text-brand-hi" />
                  <h2 className="text-xl font-semibold">Start a cut</h2>
                  <p className="mt-2 mb-5 text-sm text-muted">Drop video clips and photos here or choose files.</p>
                  {upload}
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 border-t border-line px-4 py-3">
              <button
                className="btn-secondary btn-sm min-w-16"
                disabled={!clip}
                onClick={() => {
                  if (!playing && time >= clip.end) jump(index);
                  play(!playing);
                }}
              >
                {playing ? "Pause" : "Play"}
              </button>
              <input
                className="min-w-0 flex-1 accent-brand"
                disabled={!clip}
                type="range"
                aria-label="Timeline playhead"
                min={0}
                max={total}
                step="0.01"
                value={Math.min(total, cursor)}
                onChange={(e) => {
                  let at = Number(e.target.value);
                  for (let i = 0; i < clips.length; i++) {
                    const len = lengthOf([clips[i]]);
                    if (at < len || i === clips.length - 1) {
                      jump(i, Math.min(clips[i].end, clips[i].start + at));
                      return;
                    }
                    at -= len;
                  }
                }}
              />
              <span className="font-mono text-xs text-fg-2">
                {seconds(Math.min(cursor, total))} / {seconds(total)}
              </span>
            </div>
          </div>
          <aside className="flex min-w-0 flex-col gap-4 border-t border-line p-5 lg:border-t-0 lg:border-l">
            {clip ? (
              <>
                <div>
                  <p className="eyebrow">
                    Clip {index + 1} of {clips.length}
                  </p>
                  <h2 className="mt-2 truncate font-semibold">{clip.file.name}</h2>
                </div>
                <div className="space-y-2">
                  {(["start", "end"] as const).map((k) =>
                    clip.image && k === "start" ? null : (
                      <label key={k} className="flex items-center justify-between gap-3 text-sm text-fg-2">
                        {clip.image ? "Duration" : k === "start" ? "In" : "Out"}
                        <input
                          type="range"
                          aria-label={k === "start" ? "Trim start" : "Trim end"}
                          className="min-w-0 flex-1 accent-brand"
                          min={k === "start" ? 0 : clip.start + 0.1}
                          max={k === "start" ? clip.end - 0.1 : clip.duration}
                          step=".01"
                          value={clip[k]}
                          onChange={(e) => {
                            const value = Number(e.target.value);
                            change(
                              clips.map((c, i) => (i === index ? { ...c, [k]: value } : c)),
                              index,
                              k === "end" ? Math.max(clip.start, value - 0.04) : value,
                            );
                          }}
                        />
                        <span className="font-mono text-xs">{seconds(clip[k])}</span>
                      </label>
                    ),
                  )}
                </div>
                {!clip.image && (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      className="btn-secondary btn-sm"
                      disabled={time - clip.start < 0.1 || clip.end - time < 0.1}
                      onClick={() => change(split(clips, index, time, crypto.randomUUID()), index + 1, time)}
                    >
                      Split at playhead
                    </button>
                    <label className="text-sm">
                      <input type="checkbox" checked={clip.muted} onChange={() => update({ muted: !clip.muted })} />{" "}
                      Mute
                    </label>
                  </div>
                )}
                <label className="label">
                  On-screen text
                  <textarea
                    rows={2}
                    maxLength={100}
                    className="field mt-2"
                    value={clip.caption}
                    placeholder="Add a hook or caption"
                    onChange={(e) => update({ caption: e.target.value })}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="label">
                    Text position
                    <select
                      className="field mt-1"
                      value={clip.placement}
                      onChange={(e) => update({ placement: e.target.value as Clip["placement"] })}
                    >
                      {["Top", "Middle", "Bottom"].map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </label>
                  <label className="label">
                    Framing
                    <select
                      className="field mt-1"
                      value={clip.fit}
                      onChange={(e) => update({ fit: e.target.value as Clip["fit"] })}
                    >
                      <option>Fill</option>
                      <option>Fit</option>
                    </select>
                  </label>
                </div>
                {clip.fit === "Fill" && (
                  <label className="flex items-center gap-3 text-sm text-fg-2">
                    Crop focus
                    <input
                      className="min-w-0 flex-1 accent-brand"
                      type="range"
                      value={clip.focus}
                      onChange={(e) => update({ focus: Number(e.target.value) })}
                    />
                  </label>
                )}
                <div className="flex flex-wrap gap-1">
                  <button className="btn-ghost btn-sm" disabled={!index} onClick={() => move(-1)}>
                    Earlier
                  </button>
                  <button className="btn-ghost btn-sm" disabled={index === clips.length - 1} onClick={() => move(1)}>
                    Later
                  </button>
                  <button
                    className="btn-quiet btn-sm"
                    onClick={() =>
                      change(
                        clips.filter((_, i) => i !== index),
                        Math.max(0, index - 1),
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold">Build a 15-second Reel</h2>
                {[
                  ["00–03", "Open on the miss", "Show the shot your viewer wants to fix."],
                  ["03–12", "Teach one adjustment", "Let Harry demonstrate it from the same lie."],
                  ["12–15", "Show the result", "Replay the landing and invite a save."],
                ].map(([t, title, detail]) => (
                  <div key={t} className="border-t border-line pt-4">
                    <span className="font-mono text-xs text-brand-hi">{t} s</span>
                    <h3 className="mt-1 font-medium">{title}</h3>
                    <p className="hint">{detail}</p>
                  </div>
                ))}
              </>
            )}
          </aside>
        </div>
        <section className="card min-w-0 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">
              Timeline <span className="ml-2 font-mono text-xs text-muted">{seconds(total)}</span>
            </h2>
            <button className="btn-ghost btn-sm" onClick={() => picker.current?.click()}>
              <PlusIcon />
              Add media
            </button>
          </div>
          {clip ? (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-2">
              {clips.map((c, i) => (
                <button
                  key={c.id}
                  aria-pressed={index === i}
                  onClick={() => jump(i)}
                  className={
                    "flex w-48 shrink-0 items-center gap-2 rounded-md border p-2 text-left " +
                    (index === i ? "border-brand-hi bg-brand-wash" : "border-line-strong bg-panel")
                  }
                >
                  <span
                    className="h-10 w-14 shrink-0 rounded-sm bg-cover"
                    style={{ backgroundImage: "url(" + c.thumb + ")" }}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{c.caption || c.file.name}</span>
                    <span className="font-mono text-xs text-fg-2">
                      {i + 1} · {seconds(lengthOf([c]))}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="hint">Your clips will appear here in playback order.</p>
          )}
        </section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs leading-5 text-muted">
            <p>{dirty ? "Unsaved changes · " : ""}Media stays on this device. Save before navigating away.</p>
            <p>Up to 3 minutes · MP4 when supported, otherwise WebM.</p>
            {total > 180 && (
              <p role="alert" className="text-warn">
                Trim the timeline to 180 seconds to export.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {saved && (
              <button className="btn-quiet" onClick={() => save(true)}>
                Forget draft
              </button>
            )}
            <button className="btn-secondary" disabled={!clip} onClick={() => save()}>
              Save locally
            </button>
            <button disabled={!clip || total > 180} className="btn-primary" onClick={download}>
              <DownloadIcon />
              Export video
            </button>
          </div>
        </div>
      </fieldset>
    </div>
  );
}
