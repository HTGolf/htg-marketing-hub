import { localPhoto } from "./photos";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { z } from "zod";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { https, renderEmail, type Draft, type Board } from "./model";

export function deliveryConfig() {
  const env = process.env;
  const region = env.EMAIL_AWS_REGION?.trim() || "";
  const credentials = {
    accessKeyId: env.EMAIL_AWS_ACCESS_KEY_ID?.trim() || "",
    secretAccessKey: env.EMAIL_AWS_SECRET_ACCESS_KEY?.trim() || "",
    sessionToken: env.EMAIL_AWS_SESSION_TOKEN?.trim() || undefined,
  };
  const configurationSet = env.EMAIL_SES_CONFIGURATION_SET?.trim() || "";
  const queue = env.EMAIL_SQS_URL?.trim() || "";
  const origin = https(env.EMAIL_PUBLIC_URL || "");
  const from = env.EMAIL_FROM?.trim() || "";
  const address = env.EMAIL_POSTAL_ADDRESS?.trim() || "";
  const test = Boolean(
    credentials.accessKeyId &&
      credentials.secretAccessKey &&
      /^[a-z]{2}-[a-z0-9-]+-\d$/.test(region) &&
      origin &&
      origin === new URL(origin).origin + "/" &&
      address &&
      z.email().safeParse(from).success,
  );
  const live = Boolean(
    test &&
      hasServiceRole() &&
      env.CRON_SECRET?.trim() &&
      configurationSet &&
      queue.startsWith("https://sqs." + region + ".amazonaws.com/") &&
      /^https:\/\/[^/]+\/\d{12}\/[\w-]+$/.test(queue) &&
      env.EMAIL_LIVE === "true",
  );
  return { region, credentials, configurationSet, queue, origin, from, address, test, live };
}
export function emailSetup(userId: string) {
  const { test, live, address } = deliveryConfig();
  return {
    test,
    live,
    address,
    operator: !!userId && !!process.env.EMAIL_OPERATOR_IDS?.split(",").some((id) => id.trim() === userId),
    shopify: Boolean(process.env.EMAIL_SHOPIFY_WEBHOOK_SECRET?.trim() && process.env.SHOPIFY_STORE_DOMAIN?.trim()),
  };
}

export async function loadBoard(): Promise<Board | null> {
  const db = createAdminClient();
  if (!db) return null;
  const { data, error } = await db.rpc("email_dashboard");
  return !error && data?.counts && Array.isArray(data.campaigns) ? data : null;
}

export type Job = { id: string; token: string; email: string; first_name: string; draft: Draft };

let sender: SESv2Client | undefined;
export async function deliver(job: Job, test = false) {
  const cfg = deliveryConfig();
  if (test ? !cfg.test : !cfg.live) throw new Error("Delivery is off");
  const link = test ? "" : new URL("/api/email/unsubscribe?t=" + job.token, cfg.origin).href;
  const hosted = (src: string) => (localPhoto(src) ? new URL(src, cfg.origin).href : src);
  const draft = {
    ...job.draft,
    blocks: job.draft.blocks?.map((b) =>
      b.kind === "image"
        ? { ...b, src: hosted(b.src), second: b.second ? { ...b.second, src: hosted(b.second.src) } : undefined }
        : b,
    ),
  };
  const mail = renderEmail(draft, cfg.address, link, job.first_name);
  // SES SendEmail does not accept an idempotency token. Never retry an uncertain acceptance.
  sender ??= new SESv2Client({
    region: cfg.region,
    credentials: cfg.credentials,
    maxAttempts: 1,
    ignoreConfiguredEndpointUrls: true,
  });
  const content = (Data: string) => ({ Data, Charset: "UTF-8" });
  const command = new SendEmailCommand({
    FromEmailAddress: "Harry Taylor Golf <" + cfg.from + ">",
    Destination: { ToAddresses: [job.email] },
    ConfigurationSetName: test ? undefined : cfg.configurationSet,
    EmailTags: [{ Name: "htg_delivery", Value: test ? "test" : job.id }],
    Content: {
      Simple: {
        Subject: content((test ? "[TEST] " : "") + mail.subject),
        Body: { Html: content(mail.html), Text: content(mail.text) },
        Headers: test
          ? undefined
          : [
              { Name: "List-Unsubscribe", Value: "<" + link + ">" },
              { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
            ],
      },
    },
  });
  const { MessageId } = await sender.send(command, { abortSignal: AbortSignal.timeout(12000) });
  if (!MessageId) throw new Error("Missing SES receipt");
  return MessageId;
}
