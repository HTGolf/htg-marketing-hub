"use client";

/* eslint-disable @next/next/no-img-element -- a signed storage link to the original */

import { useRef } from "react";
import { cropAround, cropZoom, isLowResolution, moveCrop, pixelRect } from "@/lib/instagram/rules";
import type { Crop, CropRatio } from "@/lib/instagram/types";

/**
 * The whole original with the crop box on top: drag the box (or use the arrow keys) to position it, and the zoom
 * slider to make it smaller. The box always has the post's ratio; the area outside it is dimmed.
 */
export function CropEditor({
  url,
  width,
  height,
  ratio,
  crop,
  onChange,
  disabled = false,
}: {
  url: string | null;
  width: number;
  height: number;
  ratio: CropRatio;
  crop: Crop;
  onChange: (crop: Crop) => void;
  disabled?: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; start: Crop; w: number; h: number } | null>(null);
  const zoom = cropZoom(width, height, ratio, crop);
  const rect = pixelRect(width, height, ratio, crop);
  const soft = isLowResolution(width, height, ratio, crop);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !frame.current) return;
    const box = frame.current.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, start: crop, w: box.width, h: box.height };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    onChange(moveCrop(d.start, (e.clientX - d.x) / d.w, (e.clientY - d.y) / d.h));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    onChange(moveCrop(crop, m[0], m[1]));
  };
  const setZoom = (z: number) => onChange(cropAround(width, height, ratio, z, crop.x + crop.w / 2, crop.y + crop.h / 2));
  const pct = (n: number) => `${(n * 100).toFixed(3)}%`;

  return (
    <div data-testid="crop-editor">
      <div className="well flex justify-center p-3">
        <div
          ref={frame}
          className="relative max-h-[380px] w-full touch-none overflow-hidden rounded-sm select-none"
          style={{ aspectRatio: `${width} / ${height}`, maxWidth: `calc(380px * ${width / height})` }}
        >
          {url ? <img src={url} alt="Original photo" draggable={false} className="absolute inset-0 h-full w-full" /> : <div className="absolute inset-0 bg-panel-2" />}
          <div
            role="group"
            tabIndex={disabled ? -1 : 0}
            aria-label="Crop box. Drag it, or use the arrow keys, to choose what shows."
            data-testid="crop-box"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
            className={`absolute border-2 border-fg shadow-[0_0_0_9999px_var(--scrim)] outline-none focus-visible:border-brand-hi ${disabled ? "" : "cursor-move"}`}
            style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h) }}
          >
            <span aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} className="border-[0.5px] border-fg/25" />
              ))}
            </span>
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex min-w-0 flex-1 items-center gap-3 text-[0.8125rem] text-fg-2">
          <span className="shrink-0">Zoom</span>
          <input
            type="range"
            min={1}
            max={4}
            step={0.01}
            value={zoom}
            disabled={disabled}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-full accent-brand"
            data-testid="crop-zoom"
          />
        </label>
        <button type="button" className="btn-quiet btn-sm" disabled={disabled} onClick={() => onChange(cropAround(width, height, ratio))}>
          Reset crop
        </button>
      </div>
      <p className="hint" data-testid="crop-size">
        Uses {rect.width} × {rect.height} px of the {width} × {height} original.
        {soft ? <span className="text-warn"> That is small for Instagram (1080 px wide), so it may look soft.</span> : null}
      </p>
    </div>
  );
}
