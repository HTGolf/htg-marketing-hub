/**
 * AI example images: start a job, record its cost against the monthly AI spend cap, and finish it into the
 * item-photos bucket. The browser polls `advanceGeneration` through the status route, so no request has to
 * stay open while the provider works.
 */
import { getSpendStatus } from "@/lib/ai/run";
import { SpendCapError } from "@/lib/ai/spend-cap";
import { MAX_PHOTOS_PER_ITEM, PHOTO_BUCKET, newStoragePath, type AllowedImageType, type ItemPhoto, type PhotoTag } from "@/lib/photos";
import { PHOTO_COLUMNS, PHOTOS_SETUP_MESSAGE, imageSize, isMissingTable } from "@/lib/photos-data";
import type { ServerSupabase } from "@/lib/supabase/server";
import { fetchFinishedImage } from "./index";
import { ImageProviderError, type FinishedImage, type ImageProvider, type ImageRequest } from "./types";

/** ai_usage.agent for example images. */
export const IMAGE_AGENT = "image_example";
/** A job still running after this long is given up on. */
export const GENERATION_TIMEOUT_MS = 10 * 60 * 1000;

async function recordImageUsage(supabase: ServerSupabase, itemId: string, provider: ImageProvider, costUsd: number): Promise<string | null> {
  const { data, error } = await supabase
    .from("ai_usage")
    .insert({ item_id: itemId, agent: IMAGE_AGENT, model: provider.id, cost_usd: costUsd })
    .select("id")
    .single();
  if (error) console.error("Failed to record image usage", error.message);
  return data ? String(data.id) : null;
}

/** The provider does not bill failed or moderated jobs, so neither does the spend cap. */
async function refundUsage(supabase: ServerSupabase, usageId: string | null) {
  if (!usageId) return;
  const { error } = await supabase.from("ai_usage").update({ cost_usd: 0 }).eq("id", usageId);
  if (error) console.error("Failed to zero image usage", error.message);
}

async function storeImage(supabase: ServerSupabase, itemId: string, provider: ImageProvider, image: FinishedImage) {
  const { bytes, type } = await fetchFinishedImage(provider, image);
  const path = newStoragePath(itemId, type as AllowedImageType);
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, bytes, { contentType: type, upsert: false });
  if (error) throw new ImageProviderError("The example was made but couldn't be saved. Please try again.", 500);
  const { width, height } = await imageSize(bytes);
  return { path, width, height };
}

export interface StartArgs {
  supabase: ServerSupabase;
  provider: ImageProvider;
  itemId: string;
  request: ImageRequest;
  caption: string;
  tag: PhotoTag;
}

export async function startGeneration({ supabase, provider, itemId, request, caption, tag }: StartArgs): Promise<ItemPhoto> {
  const { data: existing, error: countError } = await supabase.from("item_photos").select("id").eq("item_id", itemId);
  if (countError) throw new Error(isMissingTable(countError) ? PHOTOS_SETUP_MESSAGE : "Couldn't read the item's photos.");
  if ((existing ?? []).length >= MAX_PHOTOS_PER_ITEM) {
    throw new Error(`An item can have up to ${MAX_PHOTOS_PER_ITEM} photos. Delete one to add an example.`);
  }
  const status = await getSpendStatus(supabase);
  if (!status.allowed) throw new SpendCapError(status.message ?? "Monthly AI spend cap reached.");
  const price = await provider.estimateUsd(request);
  if (status.spentUsd + price > status.capUsd) {
    throw new SpendCapError(
      `This example would take AI spend past the monthly cap ($${status.capUsd.toFixed(2)}). Raise the cap in Settings to continue.`,
    );
  }

  const submitted = await provider.submit(request);
  const usageId = await recordImageUsage(supabase, itemId, provider, price);
  const base = {
    item_id: itemId,
    caption,
    tag,
    source: "generated" as const,
    prompt: request.prompt,
    provider: provider.id,
    usage_id: usageId,
  };

  let row: Record<string, unknown>;
  if (submitted.kind === "done") {
    try {
      const stored = await storeImage(supabase, itemId, provider, submitted.image);
      row = { ...base, status: "ready", storage_path: stored.path, width: stored.width, height: stored.height };
    } catch (e) {
      row = { ...base, status: "failed", error: e instanceof Error ? e.message : "The example couldn't be saved." };
    }
  } else {
    row = { ...base, status: "generating", provider_job_id: submitted.jobId };
  }
  const { data, error } = await supabase.from("item_photos").insert(row).select(PHOTO_COLUMNS).single();
  if (error || !data) throw new Error("The example was started but couldn't be saved to the item.");
  return data as ItemPhoto;
}

/**
 * Moves a generating photo along: asks the provider once and, when the image is ready, downloads it into
 * the bucket. Returns the row as it is now. Safe to call repeatedly and from two tabs at once.
 */
export async function advanceGeneration(
  supabase: ServerSupabase,
  provider: ImageProvider | null,
  photo: ItemPhoto,
  now = Date.now(),
): Promise<ItemPhoto> {
  if (photo.status !== "generating") return photo;

  const finish = async (patch: Record<string, unknown>) => {
    const { data } = await supabase
      .from("item_photos")
      .update(patch)
      .eq("id", photo.id)
      .eq("status", "generating")
      .select(PHOTO_COLUMNS);
    const updated = (data ?? [])[0] as ItemPhoto | undefined;
    return updated ?? null;
  };
  const fail = async (message: string) => {
    await refundUsage(supabase, photo.usage_id);
    return (await finish({ status: "failed", error: message })) ?? { ...photo, status: "failed" as const, error: message };
  };

  if (!provider || !photo.provider_job_id) return fail("The image generator isn't connected any more.");
  if (now - Date.parse(photo.created_at) > GENERATION_TIMEOUT_MS) return fail("The image generator took too long. Try again.");

  const result = await provider.poll(photo.provider_job_id);
  if (result.kind === "pending") return photo;
  if (result.kind === "failed") return fail(result.message);

  let stored: Awaited<ReturnType<typeof storeImage>>;
  try {
    stored = await storeImage(supabase, photo.item_id, provider, result.image);
  } catch (e) {
    return fail(e instanceof ImageProviderError ? e.message : "The example couldn't be saved. Try again.");
  }
  const updated = await finish({ status: "ready", storage_path: stored.path, width: stored.width, height: stored.height, error: null });
  if (!updated) {
    // Another request finished it first; drop this copy.
    await supabase.storage.from(PHOTO_BUCKET).remove([stored.path]).catch(() => null);
    const { data } = await supabase.from("item_photos").select(PHOTO_COLUMNS).eq("id", photo.id).maybeSingle();
    return (data as ItemPhoto | null) ?? photo;
  }
  return updated;
}
