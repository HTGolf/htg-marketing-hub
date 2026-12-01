"use client";

/* eslint-disable @next/next/no-img-element -- signed storage links and Meta's CDN; next/image can't optimise either */

import { useState } from "react";
import { GRID_TILE_RATIO, RATIO_VALUE, cropStyle, gridPlacement, truncateCaption } from "@/lib/instagram/rules";
import type { Crop, CropRatio } from "@/lib/instagram/types";

/** One image in a preview: an original shown through its crop, or a rendered final shown whole (crop null). */
export interface PreviewImage {
  url: string | null;
  crop: Crop | null;
}

/** Exactly the crop of an image, filling a box of the crop's ratio. */
export function CroppedImage({ image, alt = "" }: { image: PreviewImage; alt?: string }) {
  if (!image.url) return <div className="absolute inset-0 bg-ig-tile-2" aria-hidden />;
  if (!image.crop) return <img src={image.url} alt={alt} className="absolute inset-0 h-full w-full object-cover" draggable={false} />;
  const s = cropStyle(image.crop);
  return (
    <img
      src={image.url}
      alt={alt}
      draggable={false}
      className="absolute max-w-none select-none"
      style={{ width: s.width, height: s.height, left: s.left, top: s.top }}
    />
  );
}

const IgIcon = ({ d, size = 24, fill = false }: { d: string; size?: number; fill?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const HEART = "M16.8 3.5c-2 0-3.6 1.1-4.8 2.9-1.2-1.8-2.8-2.9-4.8-2.9C4.2 3.5 2 5.9 2 9c0 5.6 7.9 10.6 10 11.5 2.1-.9 10-5.9 10-11.5 0-3.1-2.2-5.5-5.2-5.5z";
const COMMENT = "M20.7 16.6A9.5 9.5 0 1 0 17 20.3L21.5 21.5z";
const SHARE = "M22 3 9.2 10.1M22 3l-7 18-4.1-8.8L2 9.1z";
const SAVE = "M19.5 21 12 14.3 4.5 21V3h15z";

function Avatar({ url, username, size = 32 }: { url: string | null; username: string; size?: number }) {
  return url ? (
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full bg-ig-tile-2 text-[0.7rem] font-semibold text-ig-fg uppercase"
      style={{ width: size, height: size }}
    >
      {username.slice(0, 1)}
    </span>
  );
}

/**
 * The post as it appears in the Instagram feed on a phone (dark mode): account row, the image at the chosen ratio
 * (full width), carousel counter and dots, the action row, and the caption cut the way the feed cuts it, with
 * "more" to expand.
 */
export function FeedPreview({
  username,
  pictureUrl,
  ratio,
  images,
  caption,
  timeLabel = "Just now",
  testId = "feed-preview",
}: {
  username: string;
  pictureUrl: string | null;
  ratio: CropRatio;
  images: PreviewImage[];
  caption: string;
  timeLabel?: string;
  testId?: string;
}) {
  const [index, setIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const count = Math.max(images.length, 1);
  const i = Math.min(index, count - 1);
  const cut = truncateCaption(caption);
  const shown = expanded || !cut.truncated ? caption.replace(/\s+$/u, "") : cut.text;

  return (
    <div className="mx-auto w-full max-w-[360px] rounded-[34px] border border-ig-bezel-edge bg-ig-bezel p-[9px] shadow-pop" data-testid={testId}>
      <div className="overflow-hidden rounded-[26px] bg-ig-bg font-sans text-ig-fg">
        {/* status bar */}
        <div aria-hidden className="flex h-7 items-center justify-between px-6 text-[0.6875rem] font-semibold">
          <span>9:41</span>
          <span className="h-[14px] w-[58px] rounded-full bg-ig-tile-2" />
          <span className="tracking-[0.1em]">•••</span>
        </div>
        <div className="flex items-center gap-2.5 px-3 py-2">
          <Avatar url={pictureUrl} username={username} />
          <p className="min-w-0 flex-1 truncate text-[0.84375rem] font-semibold" data-testid="preview-username">
            {username}
          </p>
          <span aria-hidden className="text-ig-fg">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="5" cy="12" r="1.6" />
              <circle cx="12" cy="12" r="1.6" />
              <circle cx="19" cy="12" r="1.6" />
            </svg>
          </span>
        </div>

        <div
          className="relative w-full overflow-hidden bg-ig-tile"
          style={{ aspectRatio: String(RATIO_VALUE[ratio]) }}
          data-testid="preview-media"
          data-ratio={ratio}
        >
          {images.length ? <CroppedImage image={images[i]} alt={`Photo ${i + 1} of ${count}`} /> : (
            <div className="absolute inset-0 grid place-items-center text-[0.8125rem] text-ig-muted">Add a photo to see it here</div>
          )}
          {count > 1 ? (
            <>
              <span className="absolute top-3 right-3 rounded-full bg-ig-badge px-2 py-0.5 text-[0.75rem] font-medium tabular-nums" data-testid="preview-counter">
                {i + 1}/{count}
              </span>
              {i > 0 ? (
                <button type="button" aria-label="Previous photo" onClick={() => setIndex(i - 1)} className="absolute top-1/2 left-2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-ig-fg/80 text-ig-bg">
                  ‹
                </button>
              ) : null}
              {i < count - 1 ? (
                <button type="button" aria-label="Next photo" onClick={() => setIndex(i + 1)} className="absolute top-1/2 right-2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-ig-fg/80 text-ig-bg" data-testid="preview-next">
                  ›
                </button>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="relative flex items-center gap-4 px-3 pt-2.5 pb-1">
          <IgIcon d={HEART} />
          <IgIcon d={COMMENT} />
          <IgIcon d={SHARE} />
          {count > 1 ? (
            <span className="absolute left-1/2 flex -translate-x-1/2 gap-1" data-testid="preview-dots" aria-hidden>
              {Array.from({ length: count }, (_, d) => (
                <span key={d} className={`h-1.5 w-1.5 rounded-full ${d === i ? "bg-ig-dot-on" : "bg-ig-dot"}`} />
              ))}
            </span>
          ) : null}
          <span className="ml-auto">
            <IgIcon d={SAVE} />
          </span>
        </div>

        <div className="px-3 pt-1 pb-4 text-[0.84375rem] leading-[1.35]">
          {caption.trim() ? (
            <p className="break-words whitespace-pre-line" data-testid="preview-caption" data-truncated={cut.truncated && !expanded ? "true" : "false"}>
              <span className="font-semibold">{username}</span> {shown}
              {cut.truncated && !expanded ? (
                <>
                  … <button type="button" className="text-ig-muted" onClick={() => setExpanded(true)} data-testid="preview-more">more</button>
                </>
              ) : null}
            </p>
          ) : (
            <p className="text-ig-muted">No caption</p>
          )}
          <p className="mt-1.5 text-[0.6875rem] text-ig-muted">{timeLabel}</p>
        </div>
      </div>
    </div>
  );
}

const CarouselMark = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="7" y="3" width="14" height="14" rx="2" />
    <path d="M17 21H5a2 2 0 0 1-2-2V7" />
  </svg>
);

/**
 * The profile grid: three columns of 3:4 tiles. The first tile is this post's first image, centre-cropped into the
 * tile the way Instagram does it by default; the rest are placeholders for older posts.
 */
export function GridPreview({
  username,
  pictureUrl,
  ratio,
  image,
  carousel,
  testId = "grid-preview",
}: {
  username: string;
  pictureUrl: string | null;
  ratio: CropRatio;
  image: PreviewImage | null;
  carousel: boolean;
  testId?: string;
}) {
  const place = gridPlacement(ratio);
  const hiddenPct = Math.round(place.hiddenShare * 100);
  return (
    <div className="mx-auto w-full max-w-[360px] rounded-[34px] border border-ig-bezel-edge bg-ig-bezel p-[9px] shadow-pop" data-testid={testId}>
      <div className="overflow-hidden rounded-[26px] bg-ig-bg pb-3 text-ig-fg">
        <div className="flex items-center gap-4 px-4 pt-5 pb-4">
          <Avatar url={pictureUrl} username={username} size={64} />
          <div className="min-w-0">
            <p className="truncate text-[0.9375rem] font-semibold">{username}</p>
            <p className="mt-1 text-[0.75rem] text-ig-muted">Profile grid preview</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-[2px]">
          {Array.from({ length: 9 }, (_, t) => (
            <div
              key={t}
              className={`relative overflow-hidden ${t === 0 ? "bg-ig-tile" : t % 2 ? "bg-ig-tile-2" : "bg-ig-tile"}`}
              style={{ aspectRatio: String(GRID_TILE_RATIO) }}
              data-testid={t === 0 ? "grid-tile" : undefined}
              aria-hidden={t === 0 ? undefined : true}
            >
              {t === 0 && image ? (
                <>
                  <div className="absolute top-0 h-full overflow-hidden" style={{ width: place.width, left: place.left }}>
                    <CroppedImage image={image} alt="This post in the profile grid" />
                  </div>
                  {carousel ? (
                    <span className="absolute top-1.5 right-1.5 text-ig-fg drop-shadow">
                      <CarouselMark />
                    </span>
                  ) : null}
                </>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <p className="px-3 pt-3 pb-1 text-center text-[0.75rem] leading-snug text-muted" data-testid="grid-note">
        Grid tiles are 3:4. Instagram centre-crops this {ratio} post, hiding about {hiddenPct}% of its width ({Math.round(hiddenPct / 2)}% each side).
      </p>
    </div>
  );
}
