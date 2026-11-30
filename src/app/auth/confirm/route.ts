import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const TYPES: readonly EmailOtpType[] = ["invite", "recovery", "email"];

/** Email link landing point: verifies the token, sets the session cookie, then routes onward. */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = TYPES.find((t) => t === searchParams.get("type"));
  const fail = () => NextResponse.redirect(new URL("/login?error=link", request.url));

  // PKCE flow: ?code=... from the default Supabase email templates.
  const code = searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail();
    return NextResponse.redirect(new URL("/set-password", request.url));
  }

  if (!tokenHash || !type) return fail();

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) return fail();

  const dest = type === "invite" || type === "recovery" ? "/set-password" : safeNext(searchParams.get("next"));
  return NextResponse.redirect(new URL(dest, request.url));
}
