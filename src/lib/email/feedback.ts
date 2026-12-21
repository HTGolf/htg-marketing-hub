import { SQSClient, ReceiveMessageCommand, DeleteMessageBatchCommand } from "@aws-sdk/client-sqs";
import type { ServerSupabase } from "@/lib/supabase/server";
import { deliveryConfig } from "./server";
import { z } from "zod";

const eventSchema = z.object({
  eventType: z.enum(["Bounce", "Complaint", "Delivery"]),
  mail: z.object({ messageId: z.string().min(1), tags: z.object({ htg_delivery: z.array(z.string()) }).optional() }),
});
const names = { Bounce: "bounced", Complaint: "complained", Delivery: "delivered" } as const;

// This queue must accept messages only from the private SES event topic via its resource policy.
// The SNS subscription uses raw delivery. There is no public feedback endpoint.
export function readEvent(body: string) {
  const { eventType, mail } = eventSchema.parse(JSON.parse(body));
  const id = mail.tags?.htg_delivery[0];
  if (!id || id === "test") return null;
  return { event_name: names[eventType], provider: mail.messageId, job_id: z.guid().parse(id) };
}
export async function drainFeedback(db: ServerSupabase, deadline: number) {
  const cfg = deliveryConfig();
  const client = new SQSClient({
    region: cfg.region,
    credentials: cfg.credentials,
    maxAttempts: 1,
    ignoreConfiguredEndpointUrls: true,
    useQueueUrlAsEndpoint: false,
  });
  const options = { QueueUrl: cfg.queue };
  let processed = 0;
  try {
    for (let batch = 0; batch < 60 && Date.now() < deadline; batch++) {
      const { Messages = [] } = await client.send(
        new ReceiveMessageCommand({ ...options, WaitTimeSeconds: 0, MaxNumberOfMessages: 10, VisibilityTimeout: 90 }),
        { abortSignal: AbortSignal.timeout(4000) },
      );
      if (!Messages.length) break;
      const entries = await Promise.all(
        Messages.map(async (msg, i) => {
          const event = readEvent(msg.Body || "");
          if (event) {
            const { data, error } = await db.rpc("email_ses_feedback", event);
            if (error || !data) throw new Error("Unmatched SES receipt");
          }
          return { Id: String(i), ReceiptHandle: msg.ReceiptHandle };
        }),
      );
      const result = await client.send(new DeleteMessageBatchCommand({ ...options, Entries: entries }), {
        abortSignal: AbortSignal.timeout(4000),
      });
      if (result.Failed?.length) throw new Error("Feedback queue unavailable");
      processed += entries.length;
    }
    return processed;
  } finally {
    client.destroy();
  }
}
