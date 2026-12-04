import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { writeAdCopy } from "@/lib/products/ads-service";
import { productIdSchema, productsErrorResponse, requireProductsUser, resultResponse } from "@/lib/products/route-helpers";

export const maxDuration = 60;

const bodySchema = z.object({ productId: productIdSchema });

/** Three Meta ads, an Instagram caption and a video idea for one product. Only on an explicit click. */
export async function POST(request: Request) {
  const u = await requireProductsUser();
  if (!u.ok) return u.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, "Invalid request");
  try {
    return resultResponse(await writeAdCopy(u.supabase, parsed.data.productId));
  } catch (e) {
    return productsErrorResponse(e, "product ad copy");
  }
}
