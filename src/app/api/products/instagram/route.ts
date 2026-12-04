import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { MAX_CAPTION } from "@/lib/instagram/rules";
import { startInstagramPost } from "@/lib/products/ads-service";
import { imageIdsSchema, productIdSchema, productsErrorResponse, requireProductsUser, resultResponse } from "@/lib/products/route-helpers";

export const maxDuration = 60;

const bodySchema = z.object({
  productId: productIdSchema,
  imageIds: imageIdsSchema,
  caption: z.string().max(MAX_CAPTION).nullish(),
});

/** A new Instagram draft with the product's photos (copied from Shopify) and a caption. Returns its id. */
export async function POST(request: Request) {
  const u = await requireProductsUser();
  if (!u.ok) return u.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  try {
    return resultResponse(await startInstagramPost(u.supabase, { email: u.email }, { ...parsed.data, caption: parsed.data.caption ?? null }));
  } catch (e) {
    return productsErrorResponse(e, "product instagram post");
  }
}
