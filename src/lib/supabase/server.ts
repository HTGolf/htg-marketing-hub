import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { EMBED_COOKIE, authCookieOptions } from "@/lib/embed";

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    {
      // Inside the Shopify admin the auth cookies must be SameSite=None; Secure; Partitioned (see lib/embed).
      cookieOptions: authCookieOptions(cookieStore.get(EMBED_COOKIE)?.value === "1"),
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Called from a Server Component: the proxy refreshes sessions, so ignore.
          }
        },
      },
    },
  );
}

export type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

/** Throws if there is no signed-in user. Used by server actions and route handlers as defence in depth. */
export async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Not signed in");
  return { supabase, user: data.user };
}
