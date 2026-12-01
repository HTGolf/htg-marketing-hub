import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { conversationIdSchema, graphIdSchema } from "@/lib/instagram/inbox-parse";
import { draftReply, requireInboxUser } from "@/lib/instagram/inbox-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("dm"), conversationId: conversationIdSchema }),
  z.object({ kind: z.literal("comment"), commentId: graphIdSchema }),
]);

/**
 * "Draft a reply": the only place the inbox calls the AI, and only when someone presses the button. Returns the
 * text for the reply box; it never sends anything.
 */
export async function POST(request: Request) {
  const user = await requireInboxUser();
  if (!user.ok) return user.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Nothing to draft a reply to.");
  return draftReply(user, parsed.data);
}
