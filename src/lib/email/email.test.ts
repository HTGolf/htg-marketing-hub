import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { parseList } from "./import";
import { renderEmail, emptyDraft, problem } from "./model";
import { deliver } from "./server";
import { GET as cron } from "@/app/api/cron/email/route";
import { readEvent } from "./feedback";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { template } from "./design";
import { GET as unsubscribe } from "@/app/api/email/unsubscribe/route";

const header =
  "Email,First Name,Email Marketing Consent,Email Suppressions,Email List Suppressions,Historic Number Of Orders";
const draft = {
  ...emptyDraft,
  subject: "Hi {{first_name}}",
  body: "<script>alert(1)</script>",
  headline: "The approach",
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Klaviyo migration", () => {
  it("deduplicates addresses and honours profile and list suppressions even with explicit consent", () => {
    const result = parseList(
      [
        header,
        'a@example.org,"A, A",SUBSCRIBED,[],[],1',
        'A@example.org,Alex,SUBSCRIBED,"[""USER_SUPPRESSED""]",[],0',
        'b@example.org,B,SUBSCRIBED,[],["blocked"],0',
        "c@example.org,C,NEVER_SUBSCRIBED,[],[],0",
        "bad,D,SUBSCRIBED,[],[],0",
        "d@example.org,D,SUBSCRIBED,[],[],1",
      ].join("\n"),
      "prelaunch",
    );
    expect(result).toMatchObject({ subscribed: 1, invalid: 1, duplicates: 1, blocked: 2, unknown: 1 });
    expect(result.contacts[0]).toMatchObject({ buyer: true, prelaunch: true, status: "blocked" });
    expect(() => parseList("Email\na@example.org", "main")).toThrow();
    expect(parseList("Email\na@example.org", "suppressions").blocked).toBe(1);
  });
  it("escapes copy and omits unsafe destinations", () => {
    const unsafe = { ...draft, url: "javascript:alert(1)" };
    expect(problem(unsafe)).toBeTruthy();
    const mail = renderEmail(unsafe, "Street", "https://hub.test/u", "<Alex>");
    expect(mail.html).not.toMatch(/<script>|javascript:/);
    expect(mail.text).toContain("https://hub.test/u");
    expect(renderEmail(draft, "", "", "").subject).toBe("Hi there");
  });
  it("fails closed and requires structured feedback", async () => {
    vi.stubEnv("EMAIL_LIVE", "false");

    const request = new Request("https://hub.test/");
    expect((await cron(request)).status).toBe(401);
    expect(() => readEvent("{}")).toThrow();
    expect(await unsubscribe().text()).toContain('method="post"');
    await expect(deliver({ id: "a", draft, email: "a@example.org", first_name: "A", token: "b" })).rejects.toThrow();
  });
  it("uses a private SES message with a delivery tag, one-click headers and hosted assets", async () => {
    const env = {
      EMAIL_LIVE: "true",
      EMAIL_AWS_REGION: "us-west-2",
      EMAIL_AWS_ACCESS_KEY_ID: "dummy",
      EMAIL_AWS_SECRET_ACCESS_KEY: "dummy",
      EMAIL_SES_CONFIGURATION_SET: "marketing",
      EMAIL_SQS_URL: "https://sqs.us-west-2.amazonaws.com/012345678901/htg",
      EMAIL_POSTAL_ADDRESS: "Street",
      EMAIL_FROM: "sender@example.org",
      NEXT_PUBLIC_SUPABASE_URL: "https://db.test",
      SUPABASE_SERVICE_ROLE_KEY: "fake",
      CRON_SECRET: "fake",
      EMAIL_PUBLIC_URL: "https://hub.test",
    };
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const send = vi.spyOn(SESv2Client.prototype, "send").mockImplementation(async () => ({ MessageId: "receipt" }));
    const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    expect(
      await deliver({
        id,
        token: "secret",
        draft: { ...template("Product feature"), subject: "Hi {{first_name}}" },
        email: "a@example.org",
        first_name: "Sam",
      }),
    ).toBe("receipt");
    expect(send.mock.calls[0][0].input).toMatchObject({
      Destination: { ToAddresses: ["a@example.org"] },
      ConfigurationSetName: "marketing",
      EmailTags: [{ Name: "htg_delivery", Value: id }],
      Content: {
        Simple: {
          Subject: { Data: "Hi Sam" },
          Headers: [
            { Name: "List-Unsubscribe", Value: "<https://hub.test/api/email/unsubscribe?t=secret>" },
            { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
          ],
          Body: { Html: { Data: expect.stringContaining("https://hub.test/email-assets/grip.jpg") } },
        },
      },
    });
    expect(
      readEvent(
        JSON.stringify({ eventType: "Complaint", mail: { messageId: "receipt", tags: { htg_delivery: [id] } } }),
      ),
    ).toEqual({ provider: "receipt", event_name: "complained", job_id: id });
  });
});

it("runs the real migration, locks audience size and enforces opt-outs at dispatch", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit int, allowed_mime_types text[]);
    `);
    await db.exec(readFileSync("supabase/migrations/0016_email.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/0017_email_images.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/0018_email_ses.sql", "utf8"));
    async function first(sql: string, args: unknown[] = []) {
      return (await db.query<{ v: unknown }>(sql, args)).rows[0]?.v;
    }
    expect(await first("select public and file_size_limit=4194304 and allowed_mime_types=array['image/jpeg','image/png'] as v from storage.buckets where id='htg-email-images'")).toBe(true);
    for (const role of ["anon", "authenticated"]) {
      for(const table of ["email_contacts","email_campaigns","email_deliveries"]) {
        expect(await first("select has_table_privilege($1,$2,'select,insert,update,delete') as v",[role,table])).toBe(false);
      }
      expect(await first("select has_function_privilege($1,'email_dashboard()','execute') as v",[role])).toBe(false);
    }
    await db.exec("set role service_role;");
    const actor = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const add = (email: string, status = "subscribed", origin = "klaviyo") =>
      first("select email_import($1,$2) v", [
        JSON.stringify([
          { email, status, first_name: "", buyer: false, prelaunch: false, consent_at: new Date().toISOString() },
        ]),
        origin,
      ]);
    const campaign = (segment: string) =>
      first("insert into email_campaigns(draft,owner_id) values($1,$2) returning id v", [
        JSON.stringify({ ...draft, segment }),
        actor,
      ]);
    const approve = (id: unknown, n: number) => first("select email_approve_ses($1,1,$2,null,$3) v", [id, n, actor]);
    const claim = () =>
      first("select email_claim_ses() v") as Promise<{ email: string; token: string; id: string } | null>;
    expect(await first("select has_function_privilege('authenticated','email_claim_ses()','execute') v")).toBe(false);
    await add("a@example.org");
    await add("b@example.org");
    await add("c@example.org", "unknown");
    const id = await campaign("all");
    await expect(approve(id, 3)).rejects.toThrow(/Audience changed/);
    await approve(id, 2);
    await expect(approve(id, 2)).rejects.toThrow();
    await add("b@example.org", "blocked");
    await add("b@example.org");
    const job = await claim();
    expect(job?.email).toBe("a@example.org");
    expect(await claim()).toBeNull();
    await first("select email_feedback('unsubscribe',null,$1) v", [job?.token]);
    await add("a@example.org", "subscribed", "shopify");
    const welcome = await campaign("welcome");
    await approve(welcome, 0);
    await add("imported@example.org");
    expect(await claim()).toBeNull();
    await add("fresh@example.org", "subscribed", "shopify");
    await add("fresh@example.org", "subscribed", "shopify");
    expect((await claim())?.email).toBe("fresh@example.org");
    expect(await claim()).toBeNull();
    await db.exec("update email_deliveries set claimed_at=now()-interval '8 minutes' where email='fresh@example.org'");
    expect(await claim()).toBeNull();
    expect(await first("select state v from email_deliveries where email='fresh@example.org'")).toBe("failed");
    await db.exec(
      "select email_ses_feedback('bounced','p1',id) from email_deliveries where email='fresh@example.org';select email_feedback('delivered','p1',null);",
    );
    expect(await first("select email_dashboard()->'counts' v")).toMatchObject({ all: 1, blocked: 3, unknown: 1 });
  } finally {
    await db.close();
  }
}, 30000);
