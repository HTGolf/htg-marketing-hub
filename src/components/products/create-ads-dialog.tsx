"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckIcon, CopyIcon, ExternalIcon, FilmIcon, InstagramIcon, SparkIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { AD_LIMITS, plainCaption, type AdCopy } from "@/lib/products/ad-copy";
import { MAX_AD_PHOTOS, formatPrice, priceLabel, type Product } from "@/lib/products/model";

async function readError(res: Response | null, fallback: string): Promise<string> {
  if (!res) return "Network error. Check your connection and try again.";
  const body = await res.json().catch(() => ({}));
  return typeof body.error === "string" && body.error && !/^\s*[[{]/.test(body.error) ? body.error : fallback;
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

/**
 * Create ads for one product: pick the store photos to use, optionally have AI write the copy, then start an
 * Instagram post (opens the composer, where the slide designer and AI photos are) or a video ad plan (opens the
 * new item, where the Creative Director and "Generate an example" are).
 */
export function CreateAdsDialog({ product: p, aiConfigured, imagesConfigured, onClose }: { product: Product; aiConfigured: boolean; imagesConfigured: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>(() => p.images.slice(0, 4).map((i) => i.id));
  const [copy, setCopy] = useState<AdCopy | null>(null);
  const [chosen, setChosen] = useState(0);
  const [caption, setCaption] = useState(() => plainCaption(p));
  const [videoIdea, setVideoIdea] = useState("");
  const [busy, setBusy] = useState<null | "copy" | "instagram" | "video">(null);
  const [error, setError] = useState<string | null>(null);

  const price = priceLabel(p);
  const toggle = (id: string) =>
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= MAX_AD_PHOTOS ? cur : [...cur, id]));
  // Keep the product's photo order whatever order they were clicked in.
  const ordered = p.images.filter((i) => picked.includes(i.id)).map((i) => i.id);

  async function writeCopy() {
    setBusy("copy");
    setError(null);
    const res = await post("/api/products/ad-copy", { productId: p.id });
    if (!res?.ok) {
      setError(await readError(res, "Couldn't write the ad copy. Try again."));
      setBusy(null);
      return;
    }
    const body = (await res.json()) as { copy: AdCopy };
    setCopy(body.copy);
    setChosen(0);
    if (body.copy.caption) setCaption(body.copy.caption);
    if (body.copy.videoIdea) setVideoIdea(body.copy.videoIdea);
    setBusy(null);
  }

  async function startInstagram() {
    setBusy("instagram");
    setError(null);
    const res = await post("/api/products/instagram", { productId: p.id, imageIds: ordered, caption });
    if (!res?.ok) {
      setError(await readError(res, "Couldn't start the Instagram post."));
      setBusy(null);
      return;
    }
    const body = (await res.json()) as { id: string; added: number; skipped: number };
    if (body.skipped) toast.error(`${body.skipped} photo${body.skipped === 1 ? "" : "s"} couldn't be copied from the store.`);
    router.push(`/instagram/${body.id}`);
  }

  async function startVideo() {
    setBusy("video");
    setError(null);
    const res = await post("/api/products/video-ad", {
      productId: p.id,
      imageIds: ordered,
      videoIdea: videoIdea.trim() || null,
      headline: copy?.variants[chosen]?.headline ?? null,
    });
    if (!res?.ok) {
      setError(await readError(res, "Couldn't start the video ad."));
      setBusy(null);
      return;
    }
    const body = (await res.json()) as { id: string };
    router.push(`/items/${body.id}`);
  }

  return (
    <Modal
      open
      wide
      onClose={onClose}
      dismissible={busy === null || busy === "copy"}
      testId="create-ads"
      title={`Create ads: ${p.title}`}
      description={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold text-fg tabular-nums">{price || "No price"}</span>
          {p.compareAt != null ? <s className="tabular-nums">{formatPrice(p.compareAt, p.currency)}</s> : null}
          {p.url ? (
            <a href={p.url} target="_blank" rel="noopener noreferrer" className="link-arrow">
              View on the website
              <ExternalIcon size={13} />
            </a>
          ) : (
            <span>Not on the website yet</span>
          )}
        </span>
      }
      footer={
        <div className="flex w-full flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[0.8125rem] text-muted">
            {ordered.length} of {p.images.length} photo{p.images.length === 1 ? "" : "s"} picked
          </p>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button type="button" className="btn-secondary" onClick={startVideo} disabled={busy !== null} data-testid="ads-video">
              <FilmIcon size={16} />
              {busy === "video" ? "Starting…" : "Plan a video ad"}
            </button>
            <button type="button" className="btn-primary" onClick={startInstagram} disabled={busy !== null || !ordered.length} data-testid="ads-instagram">
              <InstagramIcon size={16} />
              {busy === "instagram" ? "Copying photos…" : "Make Instagram post"}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-7">
        {error ? (
          <p role="alert" className="rounded-lg border border-bad-line bg-bad-wash px-4 py-3 text-sm text-fg" data-testid="ads-error">
            {error}
          </p>
        ) : null}

        <section aria-labelledby="ads-photos">
          <div className="mb-2.5 flex items-baseline justify-between gap-3">
            <h3 id="ads-photos" className="eyebrow">
              Photos from the website
            </h3>
            {p.images.length ? (
              <span className="text-[0.75rem] text-muted">Up to {MAX_AD_PHOTOS} for a post</span>
            ) : null}
          </div>
          {p.images.length ? (
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6" data-testid="ads-photos">
              {p.images.map((img) => {
                const on = picked.includes(img.id);
                const n = ordered.indexOf(img.id) + 1;
                return (
                  <li key={img.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(img.id)}
                      title={img.alt || undefined}
                      className={`relative block aspect-square w-full overflow-hidden rounded-md border bg-white transition-[box-shadow,opacity] duration-150 ${
                        on ? "border-brand shadow-[0_0_0_2px_var(--brand)]" : "border-line opacity-70 hover:opacity-100"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.thumb} alt={img.alt || `${p.title} photo`} loading="lazy" className="h-full w-full object-contain" />
                      {on ? (
                        <span className="absolute top-1 right-1 grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 text-[0.6875rem] font-bold text-on-brand tabular-nums">
                          {n}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="well px-4 py-3 text-[0.875rem] text-muted">
              This product has no photos in Shopify yet. Add photos there, or plan a video ad and generate example images on the item.
            </p>
          )}
        </section>

        <section aria-labelledby="ads-copy">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3">
            <h3 id="ads-copy" className="eyebrow">
              Ad copy
            </h3>
            {aiConfigured ? (
              <button type="button" className="btn-ghost" onClick={writeCopy} disabled={busy !== null} data-testid="ads-write-copy">
                <SparkIcon size={15} />
                {busy === "copy" ? "Writing…" : copy ? "Write new copy" : "Write ad copy with AI"}
              </button>
            ) : (
              <span className="text-[0.8125rem] text-muted">AI isn&apos;t connected, so write the copy yourself.</span>
            )}
          </div>
          {copy?.variants.length ? (
            <div role="radiogroup" aria-label="Ad variations" className="grid gap-3 md:grid-cols-3" data-testid="ads-variants">
              {copy.variants.map((v, i) => (
                <VariantCard key={i} v={v} on={chosen === i} onPick={() => setChosen(i)} />
              ))}
            </div>
          ) : (
            <p className="text-[0.8125rem] text-muted">
              {aiConfigured
                ? "Three Meta ads from different angles, an Instagram caption and a video idea, from the product page. About a cent, on the cheapest model."
                : "The caption below starts from the product name and price."}
            </p>
          )}
        </section>

        <section className="grid gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="ads-caption" className="label">
              Instagram caption
            </label>
            <textarea id="ads-caption" className="field min-h-36" value={caption} onChange={(e) => setCaption(e.target.value)} data-testid="ads-caption" />
            <p className="hint">Goes into the new post. You can change it in the composer too.</p>
          </div>
          <div>
            <label htmlFor="ads-video" className="label">
              Video ad idea <span className="label-note">optional</span>
            </label>
            <textarea
              id="ads-video"
              className="field min-h-36"
              value={videoIdea}
              placeholder="What the video shows. Left empty, the planner starts from the product."
              onChange={(e) => setVideoIdea(e.target.value)}
              data-testid="ads-video-idea"
            />
            <p className="hint">
              Plan a video ad makes a Social ad item with a brief and these photos, ready for Generate
              {imagesConfigured ? " and AI example images" : ""}.
            </p>
          </div>
        </section>
      </div>
    </Modal>
  );
}

function VariantCard({ v, on, onPick }: { v: AdCopy["variants"][number]; on: boolean; onPick: () => void }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const text = `${v.primaryText}\n\nHeadline: ${v.headline}\nDescription: ${v.description}`;
  const over = v.headline.length > AD_LIMITS.headline || v.description.length > AD_LIMITS.description;
  return (
    <div
      role="radio"
      aria-checked={on}
      tabIndex={0}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onPick();
        }
      }}
      className={`well flex cursor-pointer flex-col gap-2.5 p-3.5 text-left transition-[border-color,box-shadow] duration-150 ${on ? "border-brand-line shadow-[0_0_0_1px_var(--brand-line)]" : "hover:border-line-strong"}`}
      data-testid="ads-variant"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="chip" data-tone={on ? "brand" : "neutral"}>
          {on ? <CheckIcon size={12} strokeWidth={2.4} /> : null}
          {v.angle || "Variation"}
        </span>
        <button
          type="button"
          className="btn-quiet btn-icon -m-1.5"
          aria-label="Copy this ad"
          title="Copy"
          onClick={async (e) => {
            e.stopPropagation();
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              toast.error("Couldn't copy. Select the text instead.");
            }
          }}
        >
          {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
        </button>
      </div>
      <p className="text-[0.875rem] leading-relaxed whitespace-pre-line text-fg-2">{v.primaryText}</p>
      <div className="mt-auto border-t border-line pt-2.5">
        <p className="text-[0.875rem] font-semibold text-fg">{v.headline}</p>
        {v.description ? <p className="text-[0.8125rem] text-muted">{v.description}</p> : null}
        {over ? <p className="mt-1 text-[0.75rem] text-warn">Longer than Meta shows in the feed; trim before running.</p> : null}
      </div>
    </div>
  );
}
