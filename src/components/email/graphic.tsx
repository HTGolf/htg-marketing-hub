"use client";

import Konva from "konva";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, TrashIcon, DownloadIcon } from "@/components/ui/icons";
import { photos } from "@/lib/email/design";
import { Tool } from "./controls";

type Shape = Konva.Text | Konva.Rect | Konva.Circle | Konva.Image;
type Art = {
  stage: Konva.Stage;
  layer: Konva.Layer;
  tools: Konva.Layer;
  transform: Konva.Transformer;
  selected?: Shape;
};
const width = 600,
  height = 360;

export default function Graphic({
  src,
  storage,
  close,
  apply,
}: {
  src: string;
  storage: boolean;
  close: () => void;
  apply: (url: string, alt: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<Art | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<Shape>();
  const [message, note] = useState("");
  const [alt, setAlt] = useState("");
  const [busy, setBusy] = useState(false);
  const [, redraw] = useState(0);

  function select(art: Art, node?: Shape) {
    art.selected = node;
    art.transform.nodes(node ? [node] : []);
    setSelection(node);
  }
  function add(art: Art, node: Shape) {
    art.layer.add(node);
    node.draggable(true);
    select(art, node);
  }
  function photo(art: Art, url: string, background = false) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => {
      if (canvas.current !== art) return;
      const scale = background
        ? Math.max(width / img.width, height / img.height)
        : Math.min(310 / img.width, 260 / img.height);
      const w = img.width * scale,
        h = img.height * scale;
      const item = new Konva.Image({
        image: img,
        x: (width - w) / 2,
        y: (height - h) / 2,
        width: w,
        height: h,
        draggable: true,
      });
      art.layer.add(item);
      if (background) item.zIndex(1);
      else select(art, item);
    };
    img.onerror = () => {
      if (canvas.current === art)
        note("This photo can’t be edited here. Choose an HTG image or a file on your device.");
    };
    img.src = url;
  }

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const stage = new Konva.Stage({ container, width, height });
    const layer = new Konva.Layer();
    const tools = new Konva.Layer();
    const transform = new Konva.Transformer({
      anchorSize: 11,
      anchorCornerRadius: 2,
      borderStroke: "#bc133e",
      anchorStroke: "#bc133e",
      flipEnabled: false,
      boundBoxFunc: (old, box) => (box.width < 12 || box.height < 12 ? old : box),
    });
    stage.add(layer, tools);
    tools.add(transform);
    const art = { stage, layer, tools, transform };
    canvas.current = art;
    layer.add(new Konva.Rect({ width, height, fill: "#0a0a0a", listening: false }));
    photo(art, src || photos[0].url, true);
    layer.add(new Konva.Rect({ x: 0, y: 210, width, height: 150, fill: "#080808", opacity: 0.84, draggable: true }));
    const title = new Konva.Text({
      text: "Make it your round.",
      x: 40,
      y: 249,
      fontFamily: "Arial",
      fontStyle: "bold",
      fontSize: 46,
      fill: "#ffffff",
      draggable: true,
    });
    add(art, title);
    stage.on("mousedown touchstart", (e) => {
      if (e.target === stage) select(art);
      else if (e.target.getLayer() === layer) select(art, e.target as Shape);
    });
    const resize = () => {
      const scale = Math.min(1, container.clientWidth / width);
      if (scale > 0) {
        stage.size({ width: width * scale, height: height * scale });
        stage.scale({ x: scale, y: scale });
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    return () => {
      observer.disconnect();
      stage.destroy();
      canvas.current = null;
    };
    // Rebuilding the stage on every selection change would discard the user’s layers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  function edit(fn: (art: Art) => void) {
    if (!canvas.current || busy) return;
    fn(canvas.current);
    redraw((n) => n + 1);
  }
  async function output(insert: boolean) {
    const art = canvas.current;
    if (!art) return;
    setBusy(true);
    note("");
    try {
      art.tools.hide();
      const blob = await art.stage.toBlob({
        pixelRatio: 2 / art.stage.scaleX(),
        mimeType: "image/jpeg",
        quality: 0.94,
      });
      if (!blob) throw new Error();
      if (!insert) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "htg-banner.jpg";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      } else {
        const body = new FormData();
        body.set("file", blob, "htg-banner.jpg");
        const res = await fetch("/api/email/images", { method: "POST", body });
        const data = await res.json();
        if (!res.ok) {
          note(data.error || "Upload failed.");
          return;
        }
        apply(data.url, alt.trim());
      }
    } catch {
      note("Could not export the banner. Check the image source and storage settings.");
    } finally {
      art.tools.show();
      setBusy(false);
    }
  }
  const shape = selection;
  return (
    <Modal
      open
      title="Banner designer"
      wide
      onClose={close}
      dismissible={!busy}
      testId="banner-editor"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button className="btn-secondary btn-sm" disabled={busy} onClick={() => void output(false)}>
            <DownloadIcon size={15} />
            Download JPG
          </button>
          <button
            className="btn-primary btn-sm"
            disabled={!storage || busy || !alt.trim()}
            onClick={() => void output(true)}
          >
            {busy ? "Working…" : "Upload & insert"}
          </button>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          className="btn-secondary btn-sm"
          onClick={() =>
            edit((a) =>
              add(
                a,
                new Konva.Text({ text: "Your text", x: 60, y: 70, fontFamily: "Arial", fontSize: 34, fill: "#ffffff" }),
              ),
            )
          }
        >
          + Text
        </button>
        <button
          className="btn-secondary btn-sm"
          onClick={() => edit((a) => add(a, new Konva.Rect({ width: 130, height: 74, x: 80, y: 80, fill: "#bc133e" })))}
        >
          + Rectangle
        </button>
        <button
          className="btn-secondary btn-sm"
          onClick={() => edit((a) => add(a, new Konva.Circle({ radius: 45, x: 140, y: 110, fill: "#f9f7ee" })))}
        >
          + Circle
        </button>
        <button className="btn-secondary btn-sm" onClick={() => file.current?.click()}>
          + Photo
        </button>
        <input
          hidden
          type="file"
          aria-label="Local photo"
          ref={file}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (!["image/jpeg", "image/png", "image/webp"].includes(f.type) || f.size > 8 * 1024 * 1024)
              return note("Choose a JPEG, PNG or WebP under 8 MB.");
            const reader = new FileReader();
            reader.onload = () => edit((a) => photo(a, String(reader.result)));
            reader.readAsDataURL(f);
          }}
        />
      </div>
      <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_185px]">
        <div className="min-w-0">
          <div className="mx-auto w-full max-w-[600px] overflow-hidden" ref={host} data-testid="banner-stage" />
          <p className="hint">
            Drag layers, pull the corners to resize, or use the round handle to rotate. Export creates a single 1200 ×
            720 image.
          </p>
        </div>
        <div className="min-w-0 space-y-3">
          {shape ? (
            <>
              <div className="flex items-center justify-between">
                <Tool label="Bring forward" onClick={() => edit(() => shape.moveUp())}>
                  <ArrowUpIcon />
                </Tool>
                <Tool
                  label="Send backward"
                  onClick={() =>
                    edit(() => {
                      if (shape.zIndex() > 1) shape.moveDown();
                    })
                  }
                >
                  <ArrowDownIcon />
                </Tool>
                <Tool
                  label="Duplicate layer"
                  onClick={() => edit((a) => add(a, shape.clone({ x: shape.x() + 18, y: shape.y() + 18 }) as Shape))}
                >
                  <CopyIcon />
                </Tool>
                <Tool
                  label="Remove layer"
                  onClick={() =>
                    edit((a) => {
                      select(a);
                      shape.destroy();
                    })
                  }
                >
                  <TrashIcon />
                </Tool>
              </div>
              {shape instanceof Konva.Text && (
                <>
                  <textarea
                    aria-label="Banner text"
                    rows={3}
                    className="field"
                    value={shape.text()}
                    onChange={(e) => edit(() => shape.text(e.target.value))}
                  />
                  <select
                    aria-label="Banner font"
                    className="field"
                    value={shape.fontFamily()}
                    onChange={(e) => edit(() => shape.fontFamily(e.target.value))}
                  >
                    {["Georgia", "Arial", "Trebuchet MS", "Courier New", "Verdana"].map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={shape.fontStyle() === "bold"}
                      onChange={(e) => edit(() => shape.fontStyle(e.target.checked ? "bold" : "normal"))}
                    />
                    Bold
                  </label>
                </>
              )}
              {!(shape instanceof Konva.Image) && (
                <label className="flex items-center justify-between text-sm">
                  Layer color
                  <input
                    type="color"
                    value={String(shape.fill())}
                    onChange={(e) => edit(() => shape.fill(e.target.value))}
                  />
                </label>
              )}
              <label className="label">
                Opacity
                <input
                  type="range"
                  className="mt-1 w-full"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={shape.opacity()}
                  onChange={(e) => edit(() => shape.opacity(+e.target.value))}
                />
              </label>
            </>
          ) : (
            <p className="hint">Select a layer to edit.</p>
          )}
          <label className="label">Background photo</label>
          <div className="grid max-h-32 grid-cols-4 gap-1.5 overflow-y-auto pr-1">
            {photos.map((p) => (
              <button
                className="aspect-square overflow-hidden rounded border border-line hover:border-brand-hi"
                title={p.name}
                key={p.url}
                onClick={() =>
                  edit((a) => {
                    const previous = a.layer.getChildren()[1];
                    if (previous instanceof Konva.Image) {
                      select(a);
                      previous.destroy();
                    }
                    photo(a, p.url, true);
                  })
                }
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={p.name} className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      </div>
      <label className="label mt-4">
        Banner alt text
        <input
          className="field mt-1"
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          maxLength={200}
          placeholder="Describe the banner for readers who can’t see the image"
        />
      </label>
      <p className="hint">
        {storage
          ? "Add alt text to insert. Uploaded images are public."
          : "Connect Supabase image storage to insert your banner. You can download the JPG now."}{" "}
        Closing this editor discards its layers.
      </p>
      {message && (
        <p role="alert" className="text-sm text-warn">
          {message}
        </p>
      )}
    </Modal>
  );
}
