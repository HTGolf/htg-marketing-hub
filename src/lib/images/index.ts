/**
 * Picks the image generator from the environment. IMAGE_PROVIDER names one explicitly; otherwise the first
 * provider whose credentials are set is used. Only Higgsfield is built so far; another provider plugs in
 * by adding an entry to PROVIDERS.
 */
import { sniffImageType, type AllowedImageType } from "@/lib/photos";
import { HIGGSFIELD_ENV, createHiggsfieldProvider, isHiggsfieldConfigured, readHiggsfieldConfig } from "./higgsfield";
import { ImageProviderError, type FinishedImage, type ImageProvider, type ProviderStatus } from "./types";

type Env = Record<string, string | undefined>;

interface ProviderEntry {
  key: string;
  name: string;
  envNames: readonly string[];
  configured: (env: Env) => boolean;
  create: (env: Env) => ImageProvider;
}

const PROVIDERS: ProviderEntry[] = [
  {
    key: "higgsfield",
    name: "Higgsfield",
    envNames: HIGGSFIELD_ENV,
    configured: isHiggsfieldConfigured,
    create: (env) => createHiggsfieldProvider(readHiggsfieldConfig(env)),
  },
];

/** Shown when no image generator is configured. */
export const IMAGES_NOT_CONNECTED_MESSAGE = "Add HF_CREDENTIALS (key ID:secret) in Vercel to generate examples.";

function chosen(env: Env): ProviderEntry {
  const named = (env.IMAGE_PROVIDER ?? "").trim().toLowerCase();
  return PROVIDERS.find((p) => p.key === named) ?? PROVIDERS.find((p) => p.configured(env)) ?? PROVIDERS[0];
}

export function imageProviderStatus(env: Env = process.env): ProviderStatus {
  const p = chosen(env);
  // A provider may accept other names too (Higgsfield's older key pair), so "missing" follows `configured`.
  const missing = p.configured(env) ? [] : [...p.envNames];
  return { provider: p.key, name: p.name, configured: p.configured(env), envNames: [...p.envNames], missing };
}

export function isImageGenerationConfigured(env: Env = process.env): boolean {
  return chosen(env).configured(env);
}

/** The configured provider, or null when none is set up. */
export function getImageProvider(env: Env = process.env): ImageProvider | null {
  const p = chosen(env);
  return p.configured(env) ? p.create(env) : null;
}

const MAX_RESULT_BYTES = 15 * 1024 * 1024;

async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_RESULT_BYTES) throw new ImageProviderError("The generated image was too large to save.");
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array(await res.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RESULT_BYTES) {
      await reader.cancel();
      throw new ImageProviderError("The generated image was too large to save.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/**
 * Turns a finished image into checked bytes. URLs are fetched only from the provider's allowed hosts, each
 * redirect is checked again, and the bytes must really be a JPG, PNG or WebP image.
 */
export async function fetchFinishedImage(
  provider: ImageProvider,
  image: FinishedImage,
  fetchFn: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array; type: AllowedImageType }> {
  let bytes: Uint8Array;
  if ("bytes" in image) {
    bytes = image.bytes;
  } else {
    let url = image.url;
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      if (!provider.isAllowedResultUrl(url)) {
        console.error("[images] result URL host not allowed");
        throw new ImageProviderError("The image generator returned a link from an unexpected place, so it wasn't saved.");
      }
      try {
        res = await fetchFn(url, { redirect: "manual", signal: AbortSignal.timeout(30_000), cache: "no-store" });
      } catch {
        throw new ImageProviderError("Couldn't download the generated image. Please try again.", 503);
      }
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!next) break;
      url = new URL(next, url).toString();
      res = null;
    }
    if (!res || !res.ok) throw new ImageProviderError("Couldn't download the generated image. Please try again.", 503);
    const type = (res.headers.get("content-type") ?? "").toLowerCase();
    if (type && !type.startsWith("image/") && !type.startsWith("application/octet-stream")) {
      throw new ImageProviderError("The image generator returned something that isn't an image.");
    }
    bytes = await readCapped(res);
  }
  const type = sniffImageType(bytes);
  if (!type) throw new ImageProviderError("The image generator returned something that isn't a JPG, PNG or WebP image.");
  return { bytes, type };
}

export { ImageProviderError };
export type { ImageProvider };
