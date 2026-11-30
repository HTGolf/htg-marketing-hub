"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { destinationForLinkType, parseAuthHash } from "@/lib/auth";
import { createClient } from "@/lib/supabase/client";

const EXPIRED = "That link has expired or was already used. Ask for a new one.";

/** Completes sign-in from an implicit-flow email link (tokens in the URL fragment). */
export function AuthHashHandler() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "working" | "error">("idle");

  useEffect(() => {
    const parsed = parseAuthHash(window.location.hash);
    if (parsed.kind === "none") return;
    history.replaceState(null, "", window.location.pathname + window.location.search);
    if (parsed.kind === "error") {
      void Promise.resolve().then(() => setState("error"));
      return;
    }
    void Promise.resolve().then(() => setState("working"));
    createClient()
      .auth.setSession({ access_token: parsed.accessToken, refresh_token: parsed.refreshToken })
      .then(({ error }) => {
        if (error) {
          setState("error");
          return;
        }
        router.replace(destinationForLinkType(parsed.type));
      })
      .catch(() => setState("error"));
  }, [router]);

  if (state === "working") {
    return (
      <p role="status" className="mb-4 rounded-lg bg-brand-soft px-3 py-2 text-sm">
        Signing you in…
      </p>
    );
  }
  if (state === "error") {
    return (
      <p role="alert" className="mb-4 rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-strong">
        {EXPIRED}
      </p>
    );
  }
  return null;
}
