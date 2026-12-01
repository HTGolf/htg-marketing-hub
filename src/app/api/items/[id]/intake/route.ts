import { NextResponse } from "next/server";
import { runIntakeCheck } from "@/lib/ai/helpers";
import { isAiConfigured } from "@/lib/ai/run";
import { requireItem } from "@/lib/api-route";

export const maxDuration = 60;

/**
 * The cheap check before Generate: are there questions worth asking first? It never blocks generation:
 * any failure (no key, spend cap, API error, bad output) answers "ready" and the client generates as usual.
 */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await requireItem(ctx.params);
  if (!c.ok) return c.response;
  if (!isAiConfigured()) return NextResponse.json({ ready: true, questions: [], skipped: "config" });
  try {
    const result = await runIntakeCheck(c.supabase, c.itemId);
    return NextResponse.json(result);
  } catch (e) {
    console.error("[ai] intake check skipped", e instanceof Error ? e.name : typeof e);
    return NextResponse.json({ ready: true, questions: [], skipped: "error" });
  }
}
