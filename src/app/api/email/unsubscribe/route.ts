import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

function page(text: string, confirm = false, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Harry Taylor Golf</title>
    <main style="max-width:32rem;margin:10vh auto;padding:20px;font:17px/1.6 system-ui"><strong>Harry Taylor Golf</strong><h1>Email preferences</h1>
    <p>${text}</p>${confirm ? '<form method="post"><button style="font:inherit;padding:10px 24px">Unsubscribe</button></form>' : ""}</main></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      },
    },
  );
}
// Link previews must not change consent.
export function GET() {
  return page("Stop receiving marketing emails from Harry Taylor Golf?", true);
}
export async function POST(req: Request) {
  const token = z.guid().safeParse(new URL(req.url).searchParams.get("t"));
  if (!token.success) return page("Invalid link. Open the link in your original email.", false, 400);
  const db = createAdminClient();
  const result = await db?.rpc("email_feedback", {
    event_name: "unsubscribe",
    provider: null,
    unsubscribe_token: token.data,
  });
  if (!result || result.error) return page("Please try again in a moment.", true, 503);
  return result.data
    ? page("You have been unsubscribed from Harry Taylor Golf marketing emails.")
    : page("This link was not found.", false, 404);
}
