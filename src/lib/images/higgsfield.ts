/**
 * Higgsfield API image generator: submit a job, poll its status, download the finished image.
 *
 * Everything that may need a one-line fix after the first live test (host, auth header style, model
 * endpoint and body, price fallback, result hosts) is in `readHiggsfieldConfig` and `requestBody`.
 * Source: docs.higgsfield.ai (authentication, requests lifecycle, get-request-status, billing and
 * retention, z-image/turbo generate) and the public OpenAPI file, read 2026-12-01.
 */
import type { FinishedImage, ImageProvider, ImageRequest, PollResult, SubmitResult } from "./types";
import { ImageProviderError } from "./types";

type Env = Record<string, string | undefined>;

export interface HiggsfieldConfig {
  apiKey: string;
  apiSecret: string;
  /** Host for submit, status and estimate. Overridable for the e2e mock. */
  baseUrl: string;
  /** "authorization": `Authorization: Key id:secret` (current docs). "legacy": `hf-api-key` + `hf-secret`. */
  authStyle: "authorization" | "legacy";
  /** Model endpoint path, without a leading slash. */
  endpoint: string;
  /** Used when the estimate endpoint gives no usable number. */
  fallbackPriceUsd: number;
  /** Host suffixes the server may download results from (in addition to the base URL's own origin). */
  resultHosts: string[];
}

/**
 * The credential, as the official SDK reads it: HF_CREDENTIALS=<key-id>:<key-secret>. The older pair
 * HIGGSFIELD_API_KEY + HIGGSFIELD_API_SECRET still works when HF_CREDENTIALS is not set.
 */
export const HIGGSFIELD_ENV = ["HF_CREDENTIALS"] as const;

const DEFAULTS = {
  baseUrl: "https://api.higgsfield.ai",
  // Z-Image Turbo: a fast text-to-image model at 1K. Its price is not published; the estimate endpoint
  // gives the real one per account, and fallbackPriceUsd is a deliberately high stand-in.
  endpoint: "z-image/turbo",
  fallbackPriceUsd: 0.1,
  resultHosts: ["higgsfield.ai"],
};

const clean = (v: string | undefined) => (v ?? "").trim();

/** Key ID and secret from HF_CREDENTIALS, else from the older pair. Empty strings when neither is usable. */
export function readHiggsfieldCredentials(env: Env = process.env): { apiKey: string; apiSecret: string } {
  const combined = clean(env.HF_CREDENTIALS);
  if (combined) {
    const parts = combined.split(":");
    // Same rule as the SDK: exactly one colon.
    return parts.length === 2 ? { apiKey: parts[0].trim(), apiSecret: parts[1].trim() } : { apiKey: "", apiSecret: "" };
  }
  return { apiKey: clean(env.HIGGSFIELD_API_KEY), apiSecret: clean(env.HIGGSFIELD_API_SECRET) };
}

export function isHiggsfieldConfigured(env: Env = process.env): boolean {
  const { apiKey, apiSecret } = readHiggsfieldCredentials(env);
  return apiKey.length > 0 && apiSecret.length > 0;
}

export function readHiggsfieldConfig(env: Env = process.env): HiggsfieldConfig {
  const price = Number(clean(env.HIGGSFIELD_PRICE_USD));
  const extraHosts = clean(env.HIGGSFIELD_RESULT_HOSTS)
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/^\*?\./, ""))
    .filter(Boolean);
  return {
    ...readHiggsfieldCredentials(env),
    baseUrl: (clean(env.HIGGSFIELD_API_BASE_URL) || DEFAULTS.baseUrl).replace(/\/+$/, ""),
    authStyle: clean(env.HIGGSFIELD_AUTH_STYLE) === "legacy" ? "legacy" : "authorization",
    endpoint: (clean(env.HIGGSFIELD_IMAGE_ENDPOINT) || DEFAULTS.endpoint).replace(/^\/+|\/+$/g, ""),
    fallbackPriceUsd: Number.isFinite(price) && price > 0 ? price : DEFAULTS.fallbackPriceUsd,
    resultHosts: [...DEFAULTS.resultHosts, ...extraHosts],
  };
}

export function authHeaders(cfg: HiggsfieldConfig): Record<string, string> {
  return cfg.authStyle === "legacy"
    ? { "hf-api-key": cfg.apiKey, "hf-secret": cfg.apiSecret }
    : { Authorization: `Key ${cfg.apiKey}:${cfg.apiSecret}` };
}

/** Request body per model endpoint. Unknown endpoints get the fields every image model documents. */
export function requestBody(endpoint: string, req: ImageRequest): Record<string, unknown> {
  const prompt = req.prompt.trim();
  if (endpoint === "z-image/turbo") {
    // Documented: prompt 1-800 chars, resolution 1k|2k, aspect_ratio incl. 3:2, 1:1, 9:16, prompt_extend.
    return { prompt: prompt.slice(0, 800), resolution: "1k", aspect_ratio: req.aspectRatio, prompt_extend: false };
  }
  if (endpoint === "higgsfield-ai/soul/standard") {
    // Documented: resolution 720p|1080p, batch_size 1|4, enhance_prompt.
    return { prompt, aspect_ratio: req.aspectRatio, resolution: "720p", enhance_prompt: false, batch_size: 1 };
  }
  return { prompt, aspect_ratio: req.aspectRatio };
}

/** Only https URLs on an allowed host suffix, or the configured base URL's own origin (the e2e mock). */
export function isAllowedResultUrl(cfg: Pick<HiggsfieldConfig, "baseUrl" | "resultHosts">, raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  try {
    if (url.origin === new URL(cfg.baseUrl).origin) return true;
  } catch {
    // fall through
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return cfg.resultHosts.some((h) => host === h || host.endsWith(`.${h}`));
}

const JOB_ID = /^[A-Za-z0-9_-]{6,100}$/;

function providerError(status: number): ImageProviderError {
  if (status === 401 || status === 403) {
    return new ImageProviderError(
      "The image generator rejected its key. Check HF_CREDENTIALS in Vercel, then redeploy.",
      503,
    );
  }
  if (status === 402) return new ImageProviderError("The image generator account is out of balance. Add balance in its console, then try again.", 503);
  if (status === 429) return new ImageProviderError("The image generator is busy right now. Wait a minute and try again.", 503);
  if (status === 400 || status === 422) return new ImageProviderError("The image generator didn't accept this prompt. Try rewording it.", 422);
  return new ImageProviderError("The image generator isn't responding right now. Please try again in a minute.", 503);
}

function firstImage(body: unknown): FinishedImage | null {
  const images = (body as { images?: unknown })?.images;
  if (!Array.isArray(images)) return null;
  for (const img of images) {
    const url = (img as { url?: unknown })?.url;
    if (typeof url === "string" && url) return { url };
  }
  return null;
}

export function createHiggsfieldProvider(cfg: HiggsfieldConfig = readHiggsfieldConfig(), fetchFn: typeof fetch = fetch): ImageProvider {
  const call = async (method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 20_000) => {
    let res: Response;
    try {
      res = await fetchFn(`${cfg.baseUrl}/${path}`, {
        method,
        headers: { ...authHeaders(cfg), Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
    } catch {
      throw new ImageProviderError("Couldn't reach the image generator. Check the connection and try again.", 503);
    }
    const json = await res.json().catch(() => null);
    return { res, json };
  };

  return {
    id: `higgsfield:${cfg.endpoint}`,
    name: "Higgsfield",

    async estimateUsd(req) {
      try {
        const { res, json } = await call("POST", `estimate/${cfg.endpoint}`, requestBody(cfg.endpoint, req), 8_000);
        const usd = Number((json as { usd?: unknown } | null)?.usd);
        // A sanity bound: one example image should never cost more than a few dollars.
        if (res.ok && Number.isFinite(usd) && usd > 0 && usd < 5) return Math.round(usd * 1e6) / 1e6;
      } catch {
        // fall back below
      }
      return cfg.fallbackPriceUsd;
    },

    async submit(req): Promise<SubmitResult> {
      const { res, json } = await call("POST", cfg.endpoint, requestBody(cfg.endpoint, req), 30_000);
      if (!res.ok) {
        console.error(`[images] submit failed: status=${res.status}`);
        throw providerError(res.status);
      }
      const immediate = firstImage(json);
      if (immediate) return { kind: "done", image: immediate };
      const id = (json as { request_id?: unknown } | null)?.request_id;
      if (typeof id !== "string" || !JOB_ID.test(id)) {
        console.error("[images] submit returned no request id");
        throw new ImageProviderError("The image generator gave an unexpected answer. Please try again.");
      }
      return { kind: "pending", jobId: id };
    },

    async poll(jobId): Promise<PollResult> {
      if (!JOB_ID.test(jobId)) return { kind: "failed", reason: "failed", message: "This example can't be found any more." };
      const { res, json } = await call("GET", `requests/${encodeURIComponent(jobId)}/status`);
      if (res.status === 404) return { kind: "failed", reason: "failed", message: "The image generator no longer has this job." };
      if (!res.ok) {
        console.error(`[images] status failed: status=${res.status}`);
        throw providerError(res.status);
      }
      const status = (json as { status?: unknown } | null)?.status;
      if (status === "queued" || status === "in_progress") return { kind: "pending" };
      if (status === "completed") {
        const image = firstImage(json);
        return image
          ? { kind: "done", image }
          : { kind: "failed", reason: "failed", message: "The image generator finished without an image. Try again." };
      }
      if (status === "nsfw") {
        return { kind: "failed", reason: "moderated", message: "The image generator's content filter refused this prompt. Try rewording it." };
      }
      if (status === "canceled") return { kind: "failed", reason: "canceled", message: "The job was canceled." };
      return { kind: "failed", reason: "failed", message: "The image generator couldn't make this image. Try again or reword the prompt." };
    },

    isAllowedResultUrl: (url) => isAllowedResultUrl(cfg, url),
  };
}

export type HiggsfieldDeleteResult = "deleted" | "gone" | "failed";

/**
 * Deletes a finished request's files, prompt and parameters on Higgsfield straight away (billing records stay).
 * DELETE /requests/{id}: 200 deleted (repeatable), 404 unknown or another account's, 409 still running.
 * Source: docs.higgsfield.ai/docs/api-reference/requests/delete-request-data, read 2026-12-02.
 */
export async function deleteHiggsfieldRequest(
  cfg: HiggsfieldConfig,
  requestId: string,
  fetchFn: typeof fetch = fetch,
): Promise<HiggsfieldDeleteResult> {
  if (!JOB_ID.test(requestId)) return "failed";
  try {
    const res = await fetchFn(`${cfg.baseUrl}/requests/${encodeURIComponent(requestId)}`, {
      method: "DELETE",
      headers: { ...authHeaders(cfg), Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (res.ok) return "deleted";
    if (res.status === 404) return "gone";
    console.error(`[library] Higgsfield delete failed: status=${res.status}`);
    return "failed";
  } catch {
    return "failed";
  }
}
