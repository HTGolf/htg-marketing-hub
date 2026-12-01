/**
 * The image generator behind "Generate an example". Providers differ (some answer at once, some queue the
 * job and are polled), so the interface allows both: `submit` either returns the finished image or a job
 * id, and `poll` is asked about that job id until it finishes.
 */

export type AspectRatio = "3:2" | "1:1" | "9:16";
export const ASPECT_RATIOS: { value: AspectRatio; label: string }[] = [
  { value: "3:2", label: "Landscape" },
  { value: "1:1", label: "Square" },
  { value: "9:16", label: "Vertical" },
];

export interface ImageRequest {
  prompt: string;
  aspectRatio: AspectRatio;
}

/** A finished image, either as bytes or as a URL the server downloads (checked by `isAllowedResultUrl`). */
export type FinishedImage = { bytes: Uint8Array; mimeType: string } | { url: string };

export type SubmitResult = { kind: "done"; image: FinishedImage } | { kind: "pending"; jobId: string };

export type PollResult =
  | { kind: "pending" }
  | { kind: "done"; image: FinishedImage }
  /** `moderated`: the provider's content filter refused it. Neither outcome is billed by the provider. */
  | { kind: "failed"; reason: "failed" | "moderated" | "canceled"; message: string };

export interface ImageProvider {
  /** Stored on the photo row and in ai_usage.model. */
  id: string;
  /** Shown in Settings and the README only; the rest of the UI says "image generator". */
  name: string;
  /** Price in USD for one image of this request. Never throws; falls back to the configured price. */
  estimateUsd(req: ImageRequest): Promise<number>;
  submit(req: ImageRequest): Promise<SubmitResult>;
  poll(jobId: string): Promise<PollResult>;
  /** True when the server may download a result from this URL. */
  isAllowedResultUrl(url: string): boolean;
}

/** A provider failure with a sentence that is safe to show the team. Raw bodies stay on the server. */
export class ImageProviderError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "ImageProviderError";
    this.status = status;
  }
}

export interface ProviderStatus {
  provider: string;
  name: string;
  configured: boolean;
  /** Env var names to add in Vercel (the missing ones when partly set). */
  envNames: string[];
  missing: string[];
}
