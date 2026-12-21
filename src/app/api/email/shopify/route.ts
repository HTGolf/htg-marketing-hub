import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeShopDomain } from "@/lib/metrics/shopify-parse";

export async function POST(req: Request) {
  const secret = process.env.EMAIL_SHOPIFY_WEBHOOK_SECRET?.trim();
  const domain = normalizeShopDomain(process.env.SHOPIFY_STORE_DOMAIN ?? "");
  if (!secret || !domain) return new Response(null, { status: 503 });
  const raw = await req.text();
  const signature = Buffer.from(req.headers.get("x-shopify-hmac-sha256") || "", "base64");
  const expected = createHmac("sha256", secret).update(raw).digest();
  if (
    signature.length !== expected.length ||
    !timingSafeEqual(expected, signature) ||
    req.headers.get("x-shopify-shop-domain") !== domain ||
    req.headers.get("x-shopify-topic") !== "customers_email_marketing_consent/update"
  )
    return new Response(null, { status: 401 });
  const result = z
    .object({
      email_address: z.email().toLowerCase(),
      email_marketing_consent: z.object({
        state: z.string(),
        consent_updated_at: z.iso.datetime({ offset: true }).nullable(),
      }),
    })
    .safeParse(await new Response(raw).json().catch(() => null));
  if (!result.success) return new Response(null, { status: 400 });
  const {
    email_address: email,
    email_marketing_consent: { state, consent_updated_at: consent_at },
  } = result.data;
  const status = state === "subscribed" && consent_at ? "subscribed" : state === "unsubscribed" ? "blocked" : "unknown";
  const db = createAdminClient();
  if (!db) return new Response(null, { status: 503 });
  const { error } = await db.rpc("email_import", {
    origin: "shopify",
    rows_in: [{ email, status, consent_at, first_name: "", buyer: false, prelaunch: false }],
  });
  return new Response(null, { status: error ? 503 : 204 });
}
