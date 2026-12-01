"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlusIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";

/** Starts a draft on the server, then opens the composer. */
export function NewPostButton({ itemId = null, label = "New post", className = "btn-primary" }: { itemId?: string | null; label?: string; className?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      data-testid="ig-new"
      onClick={async () => {
        setBusy(true);
        const res = await fetch("/api/instagram/posts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemId }),
        }).catch(() => null);
        const body = (await res?.json().catch(() => ({}))) as { id?: string; error?: string } | undefined;
        if (!res?.ok || !body?.id) {
          setBusy(false);
          toast.error(body?.error ?? "Couldn't start a new post.");
          return;
        }
        router.push(`/instagram/${body.id}`);
      }}
    >
      <PlusIcon size={16} />
      {busy ? "Starting…" : label}
    </button>
  );
}
