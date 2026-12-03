import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { DESIGN_SETUP_MESSAGE, isMissingDesign } from "@/lib/instagram/design-store";
import { createClient } from "@/lib/supabase/server";

/**
 * Deletes a saved template. Its photos stay in storage: slides already made from it keep working when they are
 * opened in the designer again.
 */
export async function DELETE(_request: Request, ctx: { params: Promise<{ templateId: string }> }) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return jsonError(401, "Not signed in");
  const { templateId } = await ctx.params;
  if (!z.guid().safeParse(templateId).success) return jsonError(404, "Template not found.");
  const { data, error } = await supabase.from("instagram_design_templates").delete().eq("id", templateId).select("id");
  if (error) return isMissingDesign(error) ? jsonError(503, DESIGN_SETUP_MESSAGE, "setup") : jsonError(500, "Couldn't delete the template.");
  if (!data?.length) return jsonError(404, "Template not found.");
  return NextResponse.json({ ok: true });
}
