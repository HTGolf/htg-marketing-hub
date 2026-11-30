import { NextResponse } from "next/server";
import { z } from "zod";
import { generateForItem } from "@/lib/ai/generate";
import { AI_NOT_CONNECTED_MESSAGE, AiConfigError, isAiConfigured } from "@/lib/ai/run";
import { SECTION_KEYS, sectionKeySchema } from "@/lib/ai/schemas";
import { SpendCapError } from "@/lib/ai/spend-cap";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 300;

const bodySchema = z.object({
  sections: z.array(sectionKeySchema).min(1).optional(),
  instruction: z.string().max(2000).optional(),
  deep: z.boolean().optional(),
});

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  // Fail fast with a plain message when the key is missing, before reading data or calling Claude.
  if (!isAiConfigured()) {
    return NextResponse.json({ error: AI_NOT_CONNECTED_MESSAGE, code: "config" }, { status: 503 });
  }

  const { id } = await ctx.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  try {
    const result = await generateForItem(supabase, id, {
      sections: parsed.data.sections ?? SECTION_KEYS,
      instruction: parsed.data.instruction,
      deep: parsed.data.deep,
    });
    return NextResponse.json({ item: result.item, warning: result.brandCheckWarning ?? null });
  } catch (e) {
    if (e instanceof SpendCapError) {
      return NextResponse.json({ error: e.message, code: "spend_cap" }, { status: 402 });
    }
    if (e instanceof AiConfigError) {
      return NextResponse.json({ error: e.message, code: "config" }, { status: 503 });
    }
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Generation failed." },
      { status: 500 },
    );
  }
}
