import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { graphIdSchema } from "@/lib/instagram/inbox-parse";
import { hideComment, requireInboxUser } from "@/lib/instagram/inbox-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.object({ commentId: graphIdSchema, hide: z.boolean(), key: z.guid() });

/** Hides or shows one comment, on a person's click, recorded in the outbox. Nothing is deleted. */
export async function POST(request: Request) {
  const user = await requireInboxUser();
  if (!user.ok) return user.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "That comment couldn't be changed. Refresh and try again.");
  return hideComment(user, parsed.data);
}
