import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { startVideoAd } from "@/lib/products/ads-service";
import { imageIdsSchema, productIdSchema, productsErrorResponse, requireProductsUser, resultResponse } from "@/lib/products/route-helpers";

export const maxDuration = 60;

const bodySchema = z.object({
  productId: productIdSchema,
  imageIds: imageIdsSchema,
  videoIdea: z.string().max(1000).nullish(),
  headline: z.string().max(200).nullish(),
});

/** A new "Social ad" item with a brief from the product and its photos as references. Returns its id. */
export async function POST(request: Request) {
  const u = await requireProductsUser();
  if (!u.ok) return u.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  try {
    return resultResponse(
      await startVideoAd(u.supabase, { ...parsed.data, videoIdea: parsed.data.videoIdea ?? null, headline: parsed.data.headline ?? null }),
    );
  } catch (e) {
    return productsErrorResponse(e, "product video ad");
  }
}
