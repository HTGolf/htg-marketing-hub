"use client";

import { useEffect, useState, useTransition } from "react";
import { updateStatus } from "@/app/(app)/items/actions";
import { CheckIcon } from "@/components/ui/icons";
import { STATUS_DOT } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { STATUSES, type Status } from "@/lib/constants";

/** Native select (best on phones) styled as a status pill, with a visible saved confirmation. */
export function StatusControl({
  itemId,
  status,
  onChange,
}: {
  itemId: string;
  status: Status;
  onChange: (s: Status) => void;
}) {
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2500);
    return () => clearTimeout(t);
  }, [saved]);

  return (
    <div className="flex items-center gap-3">
      <label className="relative inline-flex items-center">
        <span className="sr-only">Status</span>
        <span
          aria-hidden
          className={`pointer-events-none absolute left-3.5 z-10 h-2 w-2 rounded-full ${STATUS_DOT[status]}`}
        />
        <select
          aria-label="Status"
          className="field h-10 w-40 rounded-full py-0 pl-8 text-sm font-medium"
          value={status}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.value as Status;
            const previous = status;
            onChange(next);
            setSaved(false);
            start(async () => {
              const res = await updateStatus(itemId, next);
              if (res.error) {
                onChange(previous);
                toast.error(`Status not saved: ${res.error}`);
              } else {
                setSaved(true);
                toast.success(`Status set to ${next}`);
              }
            });
          }}
        >
          {STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <span aria-live="polite" className="inline-flex min-w-16 items-center gap-1 text-[0.8125rem]">
        {pending ? (
          <span className="text-muted">Saving…</span>
        ) : saved ? (
          <span className="inline-flex items-center gap-1 font-medium text-good" data-testid="status-saved">
            <CheckIcon size={14} strokeWidth={2.2} />
            Saved
          </span>
        ) : null}
      </span>
    </div>
  );
}
