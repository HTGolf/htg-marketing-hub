"use client";

import { useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, TrashIcon, ImageIcon, UploadIcon } from "@/components/ui/icons";
import type { Block, BlockKind } from "@/lib/email/blocks";
import { labels, photos } from "@/lib/email/design";
import ui from "./designer.module.css";

const paths = {
  heading: "M4 5v14M20 5v14M4 12h16",
  text: "M4 6V4h16v2M12 4v16M9 20h6",
  button: "M5 6h14a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3zM9 12h6",
  divider: "M2 12h20",
  spacer: "M4 3h16M4 21h16M12 6v12M9 9l3-3 3 3M9 15l3 3 3-3",
  undo: "M9 5 3 11l6 6M3 11h10q8 0 8 8",
  redo: "M15 5l6 6-6 6M21 11H11q-8 0-8 8",
  eye: "M2 12Q12 -3 22 12Q12 27 2 12zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  left: "M4 5h16M4 10h10M4 15h16M4 20h10",
  center: "M4 5h16M7 10h10M4 15h16M7 20h10",
  right: "M4 5h16M10 10h10M4 15h16M10 20h10",
  desktop: "M2 4h20v13H2zM12 17v4M8 21h8",
  phone: "M6 2h12v20H6zM11 19h2",
  grip: "M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1",
};
export function SymbolIcon({ name, size = 18 }: { name: keyof typeof paths | "image"; size?: number }) {
  return name === "image" ? (
    <ImageIcon size={size} />
  ) : (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "grip" ? 3 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Tool({
  label,
  children,
  onClick,
  disabled,
  active,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={ui.tool}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

type Picture = { url: string; name: string };
export function Library({ choose, storage }: { choose: (photo: Picture) => void; storage: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [images, setImages] = useState<Picture[]>([]);
  const [note, setNote] = useState("");
  async function request(photo?: File) {
    if (photo && (photo.size > 4194304 || !["image/png", "image/jpeg", "image/webp"].includes(photo.type))) {
      setNote("Choose a JPEG, PNG or WebP up to 4 MB.");
      return;
    }
    setNote("");
    setBusy(true);
    try {
      const body = new FormData();
      if (photo) body.set("file", photo);
      const res = await fetch("/api/email/images", photo ? { method: "POST", body } : { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setNote(data.error || "Image library unavailable.");
        return;
      }
      if (photo) {
        const item = { url: data.url, name: "" };
        setImages((prev) => [item, ...prev]);
        choose(item);
      } else {
        setImages(data.images);
        if (!data.images.length) setNote("No uploaded images yet.");
      }
    } catch {
      setNote("Could not reach image storage. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <input
        type="file"
        hidden
        aria-label="Image file"
        accept="image/png,image/jpeg,image/webp"
        ref={file}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void request(f);
        }}
      />
      <button className="btn-secondary btn-sm w-full" disabled={!storage || busy} onClick={() => file.current?.click()}>
        <UploadIcon size={15} />
        {busy ? "Working…" : "Upload photo"}
      </button>
      <p className={ui.hint}>
        {storage
          ? "JPEG, PNG or WebP up to 4 MB. Uploads are public to anyone with the link."
          : "Connect image storage in Setup to upload. You can use the photos below or paste a public HTTPS image URL."}
      </p>
      {storage && (
        <button className="btn-link" disabled={busy} onClick={() => void request()}>
          Load uploads
        </button>
      )}
      {note && (
        <p role="status" className="text-xs text-warn">
          {note}
        </p>
      )}
      <div className={ui.gallery}>
        {[...images, ...photos].map((p) => (
          <button
            key={p.url}
            disabled={busy}
            title={p.name || "Uploaded image"}
            aria-label={"Use " + (p.name || "uploaded photo")}
            onClick={() => choose(p)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={p.name} loading="lazy" draggable={false} referrerPolicy="no-referrer" />
          </button>
        ))}
      </div>
    </>
  );
}
export function Inspector({
  block: b,
  update,
  index,
  count,
  act,
  images,
}: {
  block: Block;
  update: (patch: Partial<Block>) => void;
  index: number;
  count: number;
  act: (action: "up" | "down" | "duplicate" | "delete") => void;
  images: (second?: boolean) => void;
}) {
  const text = ["heading", "text", "button"].includes(b.kind);
  const alignment = text || b.kind === "image" || b.kind === "divider";
  function range(key: "size" | "padding" | "inset" | "radius" | "width", label: string, min: number, max: number) {
    return (
      <label className={ui.range}>
        {label}
        <output>
          {b[key]}
          {key === "width" ? "%" : "px"}
        </output>
        <input
          type="range"
          min={min}
          max={max}
          value={b[key]}
          aria-label={label}
          onChange={(e) => update({ [key]: +e.target.value })}
        />
      </label>
    );
  }
  function color(key: "color" | "background" | "fill", label: string) {
    return (
      <label className={ui.color}>
        <span>{label}</span>
        <input type="color" value={b[key]} onChange={(e) => update({ [key]: e.target.value })} />
        <span>{b[key].toUpperCase()}</span>
      </label>
    );
  }
  return (
    <>
      <div className={ui.inspectorHead}>
        <strong>{labels[b.kind]}</strong>
        <span className="ml-auto" />
        <Tool label="Move up" onClick={() => act("up")} disabled={index === 0}>
          <ArrowUpIcon size={16} />
        </Tool>
        <Tool label="Move down" onClick={() => act("down")} disabled={index === count - 1}>
          <ArrowDownIcon size={16} />
        </Tool>
        <Tool label="Duplicate block" onClick={() => act("duplicate")} disabled={count >= 40}>
          <CopyIcon size={16} />
        </Tool>
        <Tool label="Delete block" onClick={() => act("delete")}>
          <TrashIcon size={16} />
        </Tool>
      </div>
      {text && (
        <>
          <textarea
            className="field"
            aria-label="Block text"
            rows={b.kind === "text" ? 4 : 2}
            value={b.text}
            onChange={(e) => update({ text: e.target.value })}
            placeholder="Write here"
          />
          <div className={ui.fontRow}>
            <select
              className="field"
              aria-label="Font family"
              value={b.font}
              onChange={(e) => update({ font: e.target.value as Block["font"] })}
            >
              {["Arial", "Georgia", "Verdana", "Trebuchet MS", "Courier New"].map((font) => (
                <option key={font}>{font}</option>
              ))}
            </select>
            <Tool label="Bold" active={b.bold} onClick={() => update({ bold: !b.bold })}>
              <b>B</b>
            </Tool>
            <Tool label="Italic" active={b.italic} onClick={() => update({ italic: !b.italic })}>
              <i>I</i>
            </Tool>
          </div>
          {range("size", "Font size", 10, 72)}
        </>
      )}
      {b.kind === "image" && (
        <>
          <button className="btn-secondary btn-sm" onClick={() => images()}>
            Choose photo
          </button>
          <label>
            Image URL
            <input
              className="field mt-1"
              placeholder="https://"
              value={b.src}
              maxLength={2000}
              onChange={(e) => update({ src: e.target.value.trim() })}
            />
          </label>
          {b.second && (
            <div className="space-y-2 border-y border-line py-3">
              <button className="btn-secondary btn-sm" onClick={() => images(true)}>
                Choose second photo
              </button>
              <label className="block">
                Second image URL
                <input
                  className="field"
                  value={b.second.src}
                  onChange={(e) => update({ second: { ...b.second!, src: e.target.value.trim() } })}
                />
              </label>
              <label className="block">
                Second alt text
                <input
                  className="field"
                  value={b.second.alt}
                  maxLength={300}
                  onChange={(e) => update({ second: { ...b.second!, alt: e.target.value } })}
                />
              </label>
              <label className="block">
                Second link
                <input
                  className="field"
                  placeholder="https://"
                  value={b.second.url}
                  onChange={(e) => update({ second: { ...b.second!, url: e.target.value } })}
                />
              </label>
              <button className="btn-link" onClick={() => update({ second: undefined })}>
                Remove second photo
              </button>
            </div>
          )}
          <label>
            Alt text
            <input className="field mt-1" value={b.alt} onChange={(e) => update({ alt: e.target.value })} />
          </label>
        </>
      )}
      {alignment && (
        <div className={ui.align}>
          Alignment
          <span className="ml-auto" />
          {(["left", "center", "right"] as const).map((a) => (
            <Tool key={a} label={"Align " + a} active={b.align === a} onClick={() => update({ align: a })}>
              <SymbolIcon name={a} />
            </Tool>
          ))}
        </div>
      )}
      {(b.kind === "image" || b.kind === "divider") && range("width", "Width", 10, 100)}
      <div className={ui.colors}>
        {text && color("color", "Text color")}
        {(b.kind === "button" || b.kind === "divider") &&
          color("fill", b.kind === "button" ? "Button color" : "Line color")}
        {color("background", "Background")}
      </div>
      {(text || b.kind === "image") && (
        <label>
          {b.kind === "button" ? "Destination URL" : "Link · optional"}
          <input
            className="field mt-1"
            value={b.url}
            maxLength={2000}
            placeholder="https://"
            onChange={(e) => update({ url: e.target.value })}
          />
        </label>
      )}
      <div className={ui.section}>Spacing</div>
      {range("padding", "Top & bottom", 0, 80)}
      {b.kind !== "spacer" && range("inset", "Sides", 0, 80)}
      {(b.kind === "image" || b.kind === "button") && range("radius", "Corner radius", 0, 80)}
      {text && (
        <p className={ui.hint}>Use {"{{first_name}}"} to personalize the greeting. Missing names become “there”.</p>
      )}
    </>
  );
}
export type { BlockKind };
