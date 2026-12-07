/** Shared pieces of the Products API routes. Server only. */
import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, jsonError } from "@/lib/api-route";
import { readShopifyConfig } from "@/lib/metrics/shopify-parse";
import { SourceError } from "@/lib/metrics/source-error";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import type { ServiceResult } from "./ads-service";

export const productIdSchema = z.string().regex(/^gid:\/\/shopify\/Product\/\d+$/, "Unknown product");
export const imageIdsSchema = z.array(z.string().regex(/^gid:\/\/shopify\/MediaImage\/\d+$/)).max(20).default([]);

export type ProductsUser = { ok: true; supabase: ServerSupabase; email: string | null } | { ok: false; response: NextResponse };

/** Signed in, Shopify connected. Every Products route starts here. */
export async function requireProductsUser(): Promise<ProductsUser> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, response: jsonError(401, "Not signed in") };
  if (!readShopifyConfig().ok) return { ok: false, response: jsonError(503, "Shopify isn't connected.", "shopify_config") };
  return { ok: true, supabase, email: auth.user.email ?? null };
}

export function resultResponse<T extends object>(r: ServiceResult<T>): NextResponse {
  if (!r.ok) return jsonError(r.status, r.error, r.code);
  return NextResponse.json(Object.fromEntries(Object.entries(r).filter(([k]) => k !== "ok")));
}

export function productsErrorResponse(e: unknown, where: string): NextResponse {
  // Shopify failures already carry a plain sentence.
  if (e instanceof SourceError) return jsonError(502, e.message, "shopify");
  return errorResponse(e, where);
}
