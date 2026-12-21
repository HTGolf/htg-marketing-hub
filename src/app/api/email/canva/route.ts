import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getIronSession } from "iron-session";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";

const endpoint = "https://api.canva.com/rest/v1";
const route = "/api/email/canva";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers });
type Connection = { userId: string; state?: string; verifier?: string; token?: string; expires: number };
const random = () => randomBytes(48).toString("base64url");
const input = z.object({ id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), page: z.int().min(1).max(1000) });
async function handle(req: Request) {
  const account = await requireUser().catch(() => null);
  if (!account) return fail("Sign in again.", 401);
  const client = process.env.CANVA_CLIENT_ID,
    secret = process.env.CANVA_CLIENT_SECRET,
    password = process.env.CANVA_SESSION_SECRET;
  const origin = process.env.EMAIL_PUBLIC_URL?.replace(/\/$/, "");
  if (!client || !secret || !password || password.length < 32 || !origin || !origin.startsWith("https://"))
    return fail("Canva Connect needs server setup. Import a Canva PNG or JPG below.", 503);
  const userId = account.user.id;
  const redirect_uri = origin + route;
  const session = await getIronSession<Connection>(await cookies(), {
    cookieName: "htg-canva",
    password,
    ttl: 3600,
    cookieOptions: { path: route, secure: true, httpOnly: true, sameSite: "lax" },
  });
  const q = new URL(req.url).searchParams;
  const active = session.userId === userId && session.expires > Date.now();
  if (req.method === "DELETE") {
    session.destroy();
    return Response.json({ ok: true }, { headers });
  }
  if (req.method === "GET" && q.has("connect")) {
    const state = random(),
      verifier = random();
    Object.assign(session, { userId, state, verifier, expires: Date.now() + 600000, token: undefined });
    await session.save();
    const params = new URLSearchParams({
      client_id: client,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "s256",
      state,
      scope: "design:meta:read design:content:read",
      redirect_uri,
      response_type: "code",
    });
    return Response.redirect("https://www.canva.com/api/oauth/authorize?" + params);
  }
  if (req.method === "GET" && q.has("code")) {
    if (!active || !session.verifier || !session.state || session.state !== q.get("state"))
      return fail("Canva sign-in expired. Reconnect from the designer.");
    const auth = await fetch(endpoint + "/oauth/token", {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(client + ":" + secret).toString("base64") },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: q.get("code")!,
        code_verifier: session.verifier,
        redirect_uri,
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!auth.ok) return fail("Canva sign-in failed. Please reconnect.", 401);
    const data = await auth.json();
    // Store a short-lived access token only. Discard the refresh token.
    Object.assign(session, {
      token: data.access_token,
      expires: Date.now() + Math.min(3500, data.expires_in) * 1000,
      verifier: undefined,
      state: undefined,
    });
    await session.save();
    return new Response("Canva connected. Close this tab and choose Refresh in the banner designer.", {
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if (!active || !session.token) return fail("Connect Canva to load your designs.", 401);
  const api = (path: string, body?: unknown) =>
    fetch(endpoint + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + session.token, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
  if (req.method === "GET") {
    const query = q.get("query")?.trim().slice(0, 100);
    const r = await api("/designs?sort_by=modified_descending" + (query ? "&query=" + encodeURIComponent(query) : ""));
    if (!r.ok) return fail("Canva library unavailable. Try reconnecting.", r.status);
    const { items } = await r.json();
    return Response.json(
      {
        items: items.map(
          (d: { id: string; title?: string; thumbnail?: { url: string }; urls?: { edit_url: string } }) => ({
            id: d.id,
            title: d.title || "Untitled",
            thumb: d.thumbnail?.url,
            edit: d.urls?.edit_url,
          }),
        ),
      },
      { headers },
    );
  }
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Select a Canva design and page.");
  const r = await api("/exports", {
    design_id: parsed.data.id,
    format: { type: "png", width: 1200, pages: [parsed.data.page] },
  });
  if (!r.ok) return fail("Check the page number and export permissions.", r.status);
  let { job } = await r.json();
  for (let i = 0; i < 12 && job.status === "in_progress"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const status = await api("/exports/" + encodeURIComponent(job.id));
    if (!status.ok) return fail("Canva export unavailable.", 502);
    job = (await status.json()).job;
  }
  if (job.status !== "success" || !job.urls?.[0])
    return fail("Canva didn’t finish exporting. Check licenses or import a downloaded PNG.", 502);
  const url = new URL(job.urls[0]);
  if (url.origin !== "https://export-download.canva.com") return fail("Unexpected Canva download location.", 502);
  const result = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(12000) });
  if (!result.ok || result.headers.get("content-type")?.split(";")[0] !== "image/png")
    return fail("Canva download failed.", 502);
  return new Response(result.body, {
    headers: { ...headers, "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" },
  });
}
async function request(req: Request) {
  try {
    return await handle(req);
  } catch {
    return fail("Canva unavailable. Try importing a downloaded PNG or JPG.", 502);
  }
}
export { request as GET, request as POST, request as DELETE };
