/**
 * "Create ads" on the Products page. Server only. Every action reads the product live from Shopify first, so photo
 * addresses always come from Shopify's answer and never from the browser.
 * - writeAdCopy: three Meta ads, an Instagram caption and a video idea (cheapest model, spend cap, ai_usage).
 * - startInstagramPost: a draft post with the product photos, ready for the composer and the slide designer.
 * - startVideoAd: a "Social ad" item with a brief and the photos as Product references, for the Creative Director
 *   and "Generate an example".
 */
import { HELPER_MODEL } from "@/lib/ai/helpers";
import { AI_NOT_CONNECTED_MESSAGE, AiConfigError, isAiConfigured, runStructuredWithUsage } from "@/lib/ai/run";
import { BRIEF_FIELD_MAX } from "@/lib/brief";
import { cropAround, MAX_CAPTION } from "@/lib/instagram/rules";
import { INSTAGRAM_BUCKET, isMissingInstagramTable, nameFromEmail, newSourcePath } from "@/lib/instagram/store";
import { insertItem } from "@/lib/items-data";
import { MAX_CAPTION as MAX_PHOTO_CAPTION, newStoragePath, PHOTO_BUCKET } from "@/lib/photos";
import type { ServerSupabase } from "@/lib/supabase/server";
import { AD_COPY_AGENT, adCopyPrompt, adCopySchema, adCopySystem, cleanAdCopy, plainCaption, type AdCopy } from "./ad-copy";
import { MAX_AD_PHOTOS, MAX_ITEM_AD_PHOTOS, pickImages, priceLabel, productLineFor, type Product, type ProductImage } from "./model";
import { downloadProductImage, getProduct } from "./shopify-products";

export type ServiceResult<T> = ({ ok: true } & T) | { ok: false; status: number; error: string; code?: string };

const notFound = { ok: false as const, status: 404, error: "Shopify has no product with that id any more. Reload the page." };

export async function writeAdCopy(supabase: ServerSupabase, productId: string): Promise<ServiceResult<{ copy: AdCopy }>> {
  if (!isAiConfigured()) throw new AiConfigError(AI_NOT_CONNECTED_MESSAGE);
  const product = await getProduct(productId);
  if (!product) return notFound;
  const { data: vision } = await supabase.from("brand_vision").select("content").maybeSingle<{ content: string }>();
  const out = await runStructuredWithUsage({
    supabase,
    itemId: null,
    agent: AD_COPY_AGENT,
    model: HELPER_MODEL,
    system: adCopySystem(vision?.content),
    user: adCopyPrompt(product),
    schema: adCopySchema,
    maxTokens: 4000,
  });
  const copy = cleanAdCopy(out.data);
  if (!copy) return { ok: false, status: 502, error: "The ad copy came back empty. Try again." };
  return { ok: true, copy };
}

/** Downloads the photos one by one (a few at a time) and hands each to `store`; returns how many were stored. */
async function copyPhotos(images: ProductImage[], store: (img: ProductImage, file: { bytes: Buffer; width: number; height: number }, index: number) => Promise<boolean>) {
  const files = await Promise.all(images.map((img) => downloadProductImage(img)));
  let stored = 0;
  // Stored in order, so positions follow the product's photo order.
  for (let i = 0; i < images.length; i++) {
    const f = files[i];
    if (f && (await store(images[i], f, stored))) stored++;
  }
  return stored;
}

export async function startInstagramPost(
  supabase: ServerSupabase,
  user: { email: string | null | undefined },
  input: { productId: string; imageIds: string[]; caption: string | null },
): Promise<ServiceResult<{ id: string; added: number; skipped: number }>> {
  const product = await getProduct(input.productId);
  if (!product) return notFound;
  const images = pickImages(product, input.imageIds, MAX_AD_PHOTOS);
  if (!images.length) return { ok: false, status: 409, error: "This product has no photos in Shopify yet. Add some there first." };
  const caption = (input.caption?.trim() || plainCaption(product)).slice(0, MAX_CAPTION);

  const { data: post, error } = await supabase
    .from("instagram_posts")
    // Store photos are mostly square, so the post starts square (the composer can change it).
    .insert({ caption, crop_ratio: "1:1", created_by_name: nameFromEmail(user.email) })
    .select("id,crop_ratio")
    .single<{ id: string; crop_ratio: "1:1" | "4:5" | "1.91:1" }>();
  if (error || !post) {
    if (isMissingInstagramTable(error)) return { ok: false, status: 503, error: "Instagram posts aren't set up yet. Run migration 0008 in Supabase.", code: "setup" };
    return { ok: false, status: 500, error: "Couldn't start the Instagram post." };
  }
  const bucket = supabase.storage.from(INSTAGRAM_BUCKET);
  const added = await copyPhotos(images, async (_img, f, position) => {
    // Instagram needs at least 320 px on each side.
    if (f.width < 320 || f.height < 320) return false;
    const path = newSourcePath(post.id, "image/jpeg");
    const up = await bucket.upload(path, f.bytes, { contentType: "image/jpeg", upsert: false });
    if (up.error) return false;
    const { error: insertError } = await supabase.from("instagram_post_media").insert({
      post_id: post.id,
      position,
      source: "upload",
      source_photo_id: null,
      source_path: path,
      width: f.width,
      height: f.height,
      crop: cropAround(f.width, f.height, post.crop_ratio),
    });
    if (insertError) {
      await bucket.remove([path]).catch(() => null);
      return false;
    }
    return true;
  });
  if (added > 1) await supabase.from("instagram_posts").update({ format: "carousel" }).eq("id", post.id).eq("status", "draft");
  return { ok: true, id: String(post.id), added, skipped: images.length - added };
}

const brief = (s: string) => s.slice(0, BRIEF_FIELD_MAX);

/** The brief for a product ad, from the product and (when written) the AI copy the team picked. */
export function videoAdBrief(p: Product, copy: { videoIdea?: string | null; headline?: string | null } | null) {
  const price = priceLabel(p);
  return {
    goal: brief(`Sell the ${p.title}: drive clicks to the product page and purchases.`),
    key_message: brief(copy?.headline?.trim() || `${p.title}${price ? `, ${price}` : ""}. Designed by Harry Taylor.`),
    must_include: brief(
      [`The ${p.title}, clearly shown`, price ? `Price: ${price}` : null, p.url ? `Link: ${p.url}` : null].filter(Boolean).join(". "),
    ),
    placements: "Instagram and Facebook: Reels, Stories and feed",
    format: "15 to 30 second vertical video (9:16), plus a square cut-down",
    notes: brief(
      [p.description ? `From the product page: ${p.description}` : null, "Product photos from the store are attached as references."].filter(Boolean).join("\n\n"),
    ),
  };
}

export async function startVideoAd(
  supabase: ServerSupabase,
  input: { productId: string; imageIds: string[]; videoIdea: string | null; headline: string | null },
): Promise<ServiceResult<{ id: string; added: number }>> {
  const product = await getProduct(input.productId);
  if (!product) return notFound;
  const idea = input.videoIdea?.trim() || `A short video ad for the ${product.title} that shows it in use on the course and ends on the product, the price and "Shop now".`;
  const result = await insertItem(supabase, {
    title: `${product.title} ad`.slice(0, 200),
    category: "Social ad",
    product_line: productLineFor(product),
    idea: idea.slice(0, 5000),
    deliverables: "Vertical video ad (9:16), square cut-down (1:1)",
    brief: videoAdBrief(product, { videoIdea: input.videoIdea, headline: input.headline }),
  });
  if (!result.ok) return { ok: false, status: 500, error: result.error };
  const itemId = result.id;
  const images = pickImages(product, input.imageIds, MAX_ITEM_AD_PHOTOS);
  const bucket = supabase.storage.from(PHOTO_BUCKET);
  const added = await copyPhotos(images, async (img, f) => {
    const path = newStoragePath(itemId, "image/jpeg");
    const up = await bucket.upload(path, f.bytes, { contentType: "image/jpeg", upsert: false });
    if (up.error) return false;
    const { error } = await supabase.from("item_photos").insert({
      item_id: itemId,
      storage_path: path,
      caption: (img.alt || `${product.title} (from the store)`).slice(0, MAX_PHOTO_CAPTION),
      tag: "Product",
      source: "upload",
      width: f.width,
      height: f.height,
      status: "ready",
    });
    if (error) {
      await bucket.remove([path]).catch(() => null);
      return false;
    }
    return true;
  });
  return { ok: true, id: itemId, added };
}
