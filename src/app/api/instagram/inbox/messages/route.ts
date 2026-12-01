import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { conversationIdSchema } from "@/lib/instagram/inbox-parse";
import { requireInboxUser, sendDirectMessage } from "@/lib/instagram/inbox-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.object({ conversationId: conversationIdSchema, text: z.string().max(5000), key: z.guid() });

/**
 * Sends one direct message, on a person's click. The server checks the 24-hour window against Meta again,
 * takes the recipient from the conversation, and records the send (claimed once by its idempotency key).
 */
export async function POST(request: Request) {
  const user = await requireInboxUser();
  if (!user.ok) return user.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "That message couldn't be sent. Reload the conversation and try again.");
  return sendDirectMessage(user, parsed.data);
}
