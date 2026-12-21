"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, TrashIcon, DownloadIcon } from "@/components/ui/icons";
import { photo, photos, type Photo } from "@/lib/email/photos";
import { Tool, SymbolIcon } from "./controls";
import { presets, initialArt, title, loadPicture, type Artwork, type Piece } from "./artwork";
import { ArtStage, type ExportArt } from "./art-stage";
import { projects } from "./art-storage";
import { Canva } from "./canva";

const tabs = ["Designs", "Photos", "Layers", "Canva", "Saved"] as const;
const keyOf = (src: string) => Object.keys(presets).find((key) => photo(key as Photo).url === src) as Photo | undefined;
const firstText = (art: Artwork) => art.pieces.findIndex((p) => p.kind === "text");
const names: Record<string, string> = {
  lofts: "Wedge set",
  rotation: "Glove pack",
  greens: "Green repair",
  sand: "Bunker",
  change: "Glove swap",
  clubhouse: "Clubhouse",
};

export default function Graphic({
  src,
  storage,
  storageKey,
  close,
  apply,
}: {
  src: string;
  storage: boolean;
  storageKey: string;
  close: () => void;
  apply: (url: string, alt: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const exportArt = useRef<ExportArt | null>(null);
  const [art, setArt] = useState(() => initialArt(src));
  const [index, select] = useState(() => firstText(art));
  const [tab, show] = useState<(typeof tabs)[number]>("Designs");
  const [past, undo] = useState<Artwork[]>([]),
    [future, redo] = useState<Artwork[]>([]);
  const [message, note] = useState("");
  const [alt, setAlt] = useState(() => (keyOf(src) ? photo(keyOf(src)!).name : ""));
  const [busy, setBusy] = useState(false);
  const [replace, setReplace] = useState(false);
  const [name, rename] = useState("");
  const [saved, list] = useState<string[]>([]);
  const shape = art.pieces[index];
  function commit(next: Artwork, i = index) {
    undo((p) => [...p.slice(-39), art]);
    redo([]);
    setArt(next);
    select(i);
    note("");
  }
  function step(forward: boolean) {
    const stack = forward ? future : past,
      next = stack.at(-1);
    if (!next) return;
    (forward ? undo : redo)((p) => [...p, art]);
    (forward ? redo : undo)(stack.slice(0, -1));
    setArt(next);
    select(-1);
    note("");
  }
  function update(i: number, patch: Partial<Piece>) {
    commit({ ...art, pieces: art.pieces.map((p, n) => (i === n ? { ...p, ...patch } : p)) }, i);
  }
  function edit(patch: Partial<Piece>) {
    update(index, patch);
  }
  function add(p: Piece) {
    commit({ ...art, pieces: [...art.pieces, p] }, art.pieces.length);
  }
  function move(delta: number) {
    const pieces = art.pieces.slice();
    pieces.splice(index, 1);
    if (delta) pieces.splice(index + delta, 0, shape);
    commit({ ...art, pieces }, delta ? index + delta : -1);
  }
  async function addImage(url: string, label: string, swap = false) {
    try {
      const image = await loadPicture(url);
      if (swap && shape?.kind === "image" && !shape.locked) {
        edit({ src: url, name: label });
        setReplace(false);
        setAlt("");
        return;
      }
      const ratio = Math.min(360 / image.width, (art.height * 0.75) / image.height);
      const width = image.width * ratio,
        height = image.height * ratio;
      add({ kind: "image", name: label, src: url, x: (600 - width) / 2, y: (art.height - height) / 2, width, height });
    } catch {
      note("Couldn’t read this image. Choose a different file.");
    }
  }
  function importFile(f: Blob) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type) || f.size > 8 * 1024 * 1024)
      return note("Choose a JPG, PNG or WebP up to 8 MB.");
    const reader = new FileReader();
    reader.onload = () => void addImage(String(reader.result), f instanceof File ? f.name : "Canva page");
    reader.onerror = () => note("Couldn’t open that file.");
    reader.readAsDataURL(f);
  }
  useEffect(() => {
    projects(storageKey, "list")
      .then((r) => list(r.names || []))
      .catch(() => note("Local layer storage unavailable."));
  }, [storageKey]);
  async function manage(op: "save" | "open" | "remove", key: string) {
    if (!key) return;
    if (op === "remove" && !confirm("Remove this saved design from this browser?")) return;
    if (op === "save" && saved.includes(key) && !confirm("Replace this saved design?")) return;
    try {
      const { project } = await projects(storageKey, op, key, { design: art, alt });
      if (project) {
        commit(project.design, firstText(project.design));
        rename(key);
        setAlt(project.alt);
      }
      list((await projects(storageKey, "list")).names || []);
      note(op === "save" ? "Layers saved in this browser." : op === "remove" ? "Design removed." : "Design opened.");
    } catch {
      note("Couldn’t access local projects. Check browser storage.");
    }
  }
  async function output(insert: boolean, png = false) {
    if (!exportArt.current) return note("Wait for all photos to load before exporting.");
    setBusy(true);
    note("");
    try {
      const blob = await exportArt.current(png ? "image/png" : "image/jpeg");
      if (!blob) throw new Error();
      if (!insert) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "htg-banner." + (png ? "png" : "jpg");
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        return;
      }
      const body = new FormData();
      body.set("file", blob, "htg-banner.jpg");
      const res = await fetch("/api/email/images", { method: "POST", body });
      const data = await res.json();
      if (!res.ok) return note(data.error || "Upload failed.");
      apply(data.url, alt.trim());
    } catch {
      note("Could not export. Check the photo source and storage settings.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      wide
      title="Banner designer"
      onClose={close}
      dismissible={!busy}
      testId="banner-editor"
      footer={
        <div className="space-y-2">
          {message && (
            <p role="status" className="text-sm text-warn">
              {message}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <input
              className="field min-w-36 flex-1"
              aria-label="Banner alt text"
              value={alt}
              onChange={(e) => setAlt(e.target.value)}
              maxLength={250}
              placeholder="Describe the image for screen readers"
            />
            <button className="btn-secondary btn-sm" disabled={busy} onClick={() => output(false, true)}>
              PNG
            </button>
            <button className="btn-secondary btn-sm" disabled={busy} onClick={() => output(false)}>
              <DownloadIcon size={15} />
              Download JPG
            </button>
            <button
              className="btn-primary btn-sm"
              disabled={!storage || busy || !alt.trim()}
              onClick={() => output(true)}
            >
              {busy ? "Working…" : "Upload & insert"}
            </button>
          </div>
          <p className="hint">
            {storage ? "Alt text required. Inserted images are public." : "Connect image storage to insert."} Save
            layers in Saved before closing.
          </p>
        </div>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tool label="Undo layer change" disabled={!past.length} onClick={() => step(false)}>
          <SymbolIcon name="undo" />
        </Tool>
        <Tool label="Redo layer change" disabled={!future.length} onClick={() => step(true)}>
          <SymbolIcon name="redo" />
        </Tool>
        <select
          className="field max-w-40"
          aria-label="Canvas format"
          value={art.height}
          onChange={(e) => commit({ ...art, height: +e.target.value })}
        >
          {[...new Set([360, 600, 652, 750, 1066, art.height])].map((h) => (
            <option key={h} value={h}>
              {(
                { 360: "Banner", 600: "Square", 652: "Hero", 750: "Portrait", 1066: "Story" } as Record<number, string>
              )[h] || "Feature"}{" "}
              · {h * 2}px
            </option>
          ))}
        </select>
        <input
          type="color"
          aria-label="Canvas color"
          value={art.background}
          onChange={(e) => commit({ ...art, background: e.target.value })}
        />
        <button className="btn-secondary btn-sm" onClick={() => add(title("Your text", 80, 44, "#ffffff"))}>
          + Text
        </button>
        <button className="btn-secondary btn-sm" onClick={() => file.current?.click()}>
          + Photo
        </button>
        <select
          className="field max-w-32"
          aria-label="Add shape"
          value=""
          onChange={(e) => {
            const kind = e.target.value as Piece["kind"];
            add({
              kind,
              x: kind === "wave" ? 0 : 150,
              y: 150,
              fill: "#bb133d",
              ...(kind === "circle" || kind === "seal"
                ? { radius: 68 }
                : kind === "rect"
                  ? { width: 185, height: 84 }
                  : {}),
            });
          }}
        >
          <option disabled value="">
            + Shape
          </option>
          <option value="rect">Rectangle</option>
          <option value="circle">Circle</option>
          <option value="seal">Starburst</option>
          <option value="wave">Wave</option>
        </select>
        <input
          hidden
          type="file"
          aria-label="Local photo"
          ref={file}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importFile(f);
            e.target.value = "";
          }}
        />
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[170px_minmax(0,1fr)_194px]">
        <div className="min-w-0 space-y-3 max-lg:order-2">
          <div className="flex flex-wrap gap-1">
            {tabs.map((t) => (
              <button
                key={t}
                className={(tab === t ? "btn-primary" : "btn-secondary") + " btn-sm"}
                onClick={() => {
                  setReplace(false);
                  show(t);
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="max-h-96 overflow-auto pr-1">
            {tab === "Designs" && (
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(presets).map(([key, design]) => {
                  const p = photo(key as Photo);
                  return (
                    <button
                      className="text-left text-xs"
                      key={key}
                      onClick={() => {
                        commit(design, firstText(design));
                        setAlt(p.name);
                        rename("");
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt="" className="mb-1 aspect-square w-full rounded-md object-cover" />
                      {names[key]}
                    </button>
                  );
                })}
                <button
                  className="btn-secondary btn-sm col-span-2"
                  onClick={() => {
                    commit({ ...art, pieces: [] }, -1);
                    setAlt("");
                    rename("");
                  }}
                >
                  Blank canvas
                </button>
              </div>
            )}
            {tab === "Photos" && (
              <div className="grid grid-cols-2 gap-1">
                <p className="hint col-span-2">
                  {replace && shape?.kind === "image" ? "Replace selected photo" : "Add as a new layer"}
                </p>
                {photos.map((p) => (
                  <button key={p.url} title={p.name} onClick={() => void addImage(p.url, p.name, replace)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={p.name} className="aspect-square w-full rounded-md object-cover" />
                  </button>
                ))}
              </div>
            )}
            {tab === "Layers" &&
              art.pieces
                .map((p, i) => (
                  <button
                    key={i}
                    className={
                      "block w-full truncate rounded-md p-2 text-left text-xs " +
                      (i === index ? "bg-brand text-white" : "hover:bg-surface")
                    }
                    aria-pressed={i === index}
                    onClick={() => select(i)}
                  >
                    {p.hidden ? "○ " : p.locked ? "◆ " : ""}
                    {p.text || p.name || p.kind}
                  </button>
                ))
                .reverse()}
            {tab === "Canva" && <Canva importFile={importFile} choose={() => file.current?.click()} />}
            {tab === "Saved" && (
              <div className="space-y-2">
                <input
                  className="field"
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                  placeholder="Project name"
                  maxLength={80}
                  aria-label="Project name"
                />
                <button
                  className="btn-primary btn-sm w-full"
                  disabled={!name.trim()}
                  onClick={() => manage("save", name.trim())}
                >
                  Save layers
                </button>
                <p className="hint">Private to this browser.</p>
                {saved.map((k) => (
                  <div key={k} className="flex items-center gap-1">
                    <button className="flex-1 truncate text-left text-sm" onClick={() => manage("open", k)}>
                      {k}
                    </button>
                    <Tool label={"Remove " + k} onClick={() => manage("remove", k)}>
                      <TrashIcon />
                    </Tool>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="min-w-0 max-lg:order-1">
          <div className="flex min-h-72 items-center rounded-xl bg-canvas py-6">
            <ArtStage
              design={art}
              index={index}
              select={select}
              change={update}
              note={note}
              ready={(fn) => {
                exportArt.current = fn;
              }}
            />
          </div>
          <p className="hint mt-2 text-center">1200 × {art.height * 2} · Drag to move, resize or rotate</p>
        </div>
        <div className="min-w-0 space-y-3 max-lg:order-3">
          {shape ? (
            <>
              <div className="flex justify-between">
                <Tool label="Bring forward" disabled={index === art.pieces.length - 1} onClick={() => move(1)}>
                  <ArrowUpIcon />
                </Tool>
                <Tool label="Send backward" disabled={index === 0} onClick={() => move(-1)}>
                  <ArrowDownIcon />
                </Tool>
                <Tool
                  label="Duplicate layer"
                  onClick={() => add({ ...shape, x: shape.x + 15, y: shape.y + 15, locked: false })}
                >
                  <CopyIcon />
                </Tool>
                <Tool label="Remove layer" disabled={shape.locked} onClick={() => move(0)}>
                  <TrashIcon />
                </Tool>
              </div>
              <div className="flex gap-3 text-sm">
                <label>
                  <input type="checkbox" checked={!!shape.locked} onChange={() => edit({ locked: !shape.locked })} />{" "}
                  Lock
                </label>
                <label>
                  <input type="checkbox" checked={!!shape.hidden} onChange={() => edit({ hidden: !shape.hidden })} />{" "}
                  Hide
                </label>
              </div>
              {shape.kind === "text" && (
                <>
                  <textarea
                    className="field"
                    aria-label="Banner text"
                    rows={2}
                    maxLength={500}
                    value={shape.text}
                    onChange={(e) => edit({ text: e.target.value })}
                  />
                  <select
                    aria-label="Banner font"
                    className="field"
                    value={shape.fontFamily}
                    onChange={(e) => edit({ fontFamily: e.target.value })}
                  >
                    {["Oswald Variable", "Arial", "Georgia", "Trebuchet MS", "Verdana", "Courier New"].map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                  <div className="flex items-center justify-between">
                    <button
                      className="btn-secondary btn-sm font-bold"
                      aria-pressed={shape.fontStyle === "bold"}
                      onClick={() => edit({ fontStyle: shape.fontStyle === "bold" ? "normal" : "bold" })}
                    >
                      Bold
                    </button>
                    {(["left", "center", "right"] as const).map((a) => (
                      <Tool key={a} label={"Align " + a} active={shape.align === a} onClick={() => edit({ align: a })}>
                        <SymbolIcon name={a} />
                      </Tool>
                    ))}
                  </div>
                  <label className="label">
                    Size · {shape.fontSize}
                    <input
                      type="range"
                      className="w-full"
                      min={10}
                      max={160}
                      value={shape.fontSize}
                      onChange={(e) => edit({ fontSize: +e.target.value })}
                    />
                  </label>
                </>
              )}
              {shape.kind === "image" ? (
                <>
                  <button
                    className="btn-secondary btn-sm w-full"
                    disabled={shape.locked}
                    onClick={() => {
                      setReplace(true);
                      show("Photos");
                    }}
                  >
                    Swap photo
                  </button>
                  <button
                    className="btn-secondary btn-sm w-full"
                    onClick={() =>
                      edit({ x: 0, y: 0, width: 600, height: art.height, scaleX: 1, scaleY: 1, rotation: 0 })
                    }
                  >
                    Fill canvas
                  </button>
                  <details>
                    <summary className="cursor-pointer text-sm">Adjust crop</summary>
                    {(["zoom", "focusX", "focusY"] as const).map((key) => (
                      <label className="label" key={key}>
                        {{ zoom: "Zoom", focusX: "Horizontal", focusY: "Vertical" }[key]}
                        <input
                          className="w-full"
                          type="range"
                          min={key === "zoom" ? 1 : 0}
                          max={key === "zoom" ? 4 : 1}
                          step=".01"
                          value={shape[key] ?? (key === "zoom" ? 1 : 0.5)}
                          onChange={(e) => edit({ [key]: +e.target.value })}
                        />
                      </label>
                    ))}
                  </details>
                </>
              ) : (
                <label className="label flex justify-between">
                  Layer color
                  <input type="color" value={shape.fill} onChange={(e) => edit({ fill: e.target.value })} />
                </label>
              )}
              <label className="label">
                Opacity
                <input
                  className="w-full"
                  type="range"
                  min=".05"
                  max="1"
                  step=".05"
                  value={shape.opacity ?? 1}
                  onChange={(e) => edit({ opacity: +e.target.value })}
                />
              </label>
              <label className="label">
                Rotate · {Math.round(shape.rotation || 0)}°
                <input
                  className="w-full"
                  type="range"
                  min="-180"
                  max="180"
                  value={shape.rotation || 0}
                  onChange={(e) => edit({ rotation: +e.target.value })}
                />
              </label>
            </>
          ) : (
            <p className="hint">Choose a layer on the canvas or in Layers.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
