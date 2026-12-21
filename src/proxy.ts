import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/auth";
import { guides, guidePath } from "@/lib/email/guides";
import { EMBED_COOKIE, EMBED_MARKER_OPTIONS, authCookieOptions, frameAncestors, isCrossOrigin, isEmbeddedRequest } from "@/lib/embed";

/**
 * Invite-only gate: every request (pages and API routes) without a valid
 * Supabase session is redirected to /login. Also refreshes the session cookie.
 *
 * Whatever this returns (page, redirect or error) carries the cookies a token
 * refresh wrote, with their full options: refresh tokens rotate, so a response
 * that drops them leaves the browser holding a used token and signs the user
 * out on a later request.
 *
 * Also: who may frame the hub (Content-Security-Policy frame-ancestors), the embedded (Shopify admin) cookie
 * attributes, and a same-origin check for state-changing API calls.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const pathname = request.nextUrl.pathname;
  const isLogin = pathname === "/login";
  // The crons have no session: each checks its own bearer secret (and must not be redirected, which a cron
  // treats as final).
  // These handlers verify a per-delivery token or a webhook signature. No session cookies are needed.
  if (["/api/email/unsubscribe", "/api/email/shopify"].includes(pathname)) {
    return NextResponse.next();
  }
  const isCron = pathname === "/api/cron/agents" || pathname === "/api/cron/instagram" || pathname === "/api/cron/email";
  // Fixed editorial guides only. Drafts and all editor routes remain private.
  const isGuide = ["GET","HEAD"].includes(request.method) && guides.some(g=>guidePath(g.slug)===pathname);
  const isPublic = isLogin || pathname === "/auth/confirm" || isCron || isGuide;
  const csp = frameAncestors(process.env.SHOPIFY_STORE_DOMAIN, process.env.FRAME_ANCESTORS_EXTRA);

  // Embedded cookies are SameSite=None, so the browser would send them with a POST from any site: API routes
  // accept state changes from this origin only. (Server actions already check Origin against Host.)
  if (pathname.startsWith("/api/")) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (isCrossOrigin(request.method, request.headers.get("origin"), host)) {
      const res = NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
      res.headers.set("Content-Security-Policy", csp);
      return res;
    }
  }

  const embedded = isEmbeddedRequest({
    marker: request.cookies.get(EMBED_COOKIE)?.value,
    secFetchDest: request.headers.get("sec-fetch-dest"),
    params: request.nextUrl.searchParams,
  });
  const markEmbedded = embedded && request.cookies.get(EMBED_COOKIE)?.value !== "1";
  // Let server actions, route handlers and pages in this same request see the marker too.
  if (markEmbedded) request.cookies.set(EMBED_COOKIE, "1");

  let response = NextResponse.next({ request });
  let signedIn = false;
  let authUnavailable = false;
  // Cookies and no-store headers from a refresh, re-applied to whichever response is returned.
  let written: { name: string; value: string; options: CookieOptions }[] = [];
  const noStore: Record<string, string> = {};

  if (url && anonKey) {
    const supabase = createServerClient(url, anonKey, {
      cookieOptions: authCookieOptions(embedded),
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          written = [...written.filter((w) => !cookiesToSet.some((c) => c.name === w.name)), ...cookiesToSet];
          Object.assign(noStore, headers);
        },
      },
    });
    try {
      const { data, error } = await supabase.auth.getUser();
      signedIn = Boolean(data.user);
      // Supabase unreachable or failing (network, 5xx): the session is still valid, so keep it and say so
      // instead of sending the user to /login as if they had been signed out.
      authUnavailable = !signedIn && error != null && isAuthRetryableFetchError(error);
    } catch {
      authUnavailable = true;
    }
  }

  const finish = <T extends NextResponse>(res: T): T => {
    for (const { name, value, options } of written) res.cookies.set(name, value, options);
    if (markEmbedded) res.cookies.set(EMBED_COOKIE, "1", EMBED_MARKER_OPTIONS);
    for (const [k, v] of Object.entries(noStore)) res.headers.set(k, v);
    res.headers.set("Content-Security-Policy", csp);
    return res;
  };

  if (authUnavailable && !isPublic && hasAuthCookie(request)) {
    const wantsHtml = (request.headers.get("accept") ?? "").includes("text/html");
    return finish(
      wantsHtml
        ? new NextResponse(UNAVAILABLE_HTML, {
            status: 503,
            headers: { "Content-Type": "text/html; charset=utf-8", "Retry-After": "5", "Cache-Control": "no-store" },
          })
        : NextResponse.json({ error: "Sign-in service unavailable, try again" }, { status: 503, headers: { "Retry-After": "5" } }),
    );
  }

  // PKCE links land on / or /login with ?code=...; hand them to the confirm route.
  const code = request.nextUrl.searchParams.get("code");
  if (!signedIn && code && (pathname === "/" || isLogin)) {
    const confirm = new URL("/auth/confirm", request.url);
    confirm.searchParams.set("code", code);
    return finish(NextResponse.redirect(confirm));
  }

  if (!signedIn && !isPublic) {
    const login = new URL("/login", request.url);
    // Pages come back to where they were asked for, with their query (Shopify's embedded/host/shop params).
    const isPage = request.method === "GET" && !pathname.startsWith("/api/");
    const back = pathname + request.nextUrl.search;
    if (isPage && back !== "/") login.searchParams.set("next", back);
    return finish(NextResponse.redirect(login));
  }
  if (signedIn && isLogin) {
    return finish(NextResponse.redirect(new URL(safeNext(request.nextUrl.searchParams.get("next")), request.url)));
  }
  return finish(response);
}

function hasAuthCookie(request: NextRequest) {
  return request.cookies.getAll().some((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name) && c.value !== "");
}

const UNAVAILABLE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5"><title>Reconnecting</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0c;color:#ececef;font:16px/1.5 system-ui,sans-serif;padding:24px}main{max-width:26rem}a{color:inherit}</style></head><body><main><h1 style="font-size:1.25rem">Reconnecting…</h1><p>We couldn't reach the sign-in service just now. You're still signed in; this page retries by itself in a few seconds.</p><p><a href="">Try again now</a></p></main></body></html>`;

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
