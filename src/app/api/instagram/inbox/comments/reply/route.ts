import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { graphIdSchema } from "@/lib/instagram/inbox-parse";
import { replyComment, requireInboxUser } from "@/lib/instagram/inbox-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.object({ commentId: graphIdSchema, text: z.string().max(5000), key: z.guid() });

/** Posts one public reply under a comment, on a person's click, recorded in the outbox. */
export async function POST(request: Request) {
  const user = await requireInboxUser();
  if (!user.ok) return user.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "That reply couldn't be posted. Refresh and try again.");
  return replyComment(user, parsed.data);
}
