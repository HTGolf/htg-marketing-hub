"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { AlertIcon, CheckIcon, CloseIcon, InfoIcon } from "./icons";

type Tone = "success" | "error" | "info";
interface Toast {
  id: number;
  tone: Tone;
  message: string;
}
interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

// Every toast dismisses itself. Errors stay a little longer; they are also shown inline next to the form.
const DURATION: Record<Tone, number> = { success: 3000, info: 4000, error: 6000 };

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((all) => all.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const push = useCallback(
    (tone: Tone, message: string) => {
      const id = nextId.current++;
      setToasts((all) => [...all.slice(-3), { id, tone, message }]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), DURATION[tone]),
      );
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (m) => push("success", m),
      error: (m) => push("error", m),
      info: (m) => push("info", m),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="status"
        aria-live="polite"
        // Top of the screen, clear of the bottom tab bar and of the primary actions at the foot of forms.
        // Below the sticky mobile header on phones; centred over the content column on desktop.
        className="pointer-events-none fixed inset-x-0 top-[calc(3.5rem+0.5rem)] z-50 flex flex-col items-center gap-2 px-4 lg:top-[calc(4rem+0.75rem)] lg:left-[76px] lg:px-6"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            data-toast={t.tone}
            className="pointer-events-auto flex w-full max-w-sm animate-toast-in items-start gap-3 rounded-lg border border-line-strong bg-surface-3 px-4 py-3 text-sm text-fg shadow-pop"
          >
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                t.tone === "success" ? "bg-good-wash text-good" : t.tone === "error" ? "bg-bad-wash text-bad" : "bg-panel-hi text-fg-2"
              }`}
            >
              {t.tone === "success" ? <CheckIcon size={13} strokeWidth={2.4} /> : t.tone === "error" ? <AlertIcon size={12} strokeWidth={2.2} /> : <InfoIcon size={13} />}
            </span>
            <p className="flex-1 leading-snug">{t.message}</p>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="-m-2 grid h-9 w-9 shrink-0 place-items-center rounded-sm text-muted transition-colors hover:bg-panel-2 hover:text-fg"
              aria-label="Dismiss notification"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/**
 * Turns a `?saved=1` redirect from a server action into a success toast, then tidies the URL
 * so a reload does not repeat it. Errors stay inline on the page, next to the form.
 */
export function FlashToast({ message }: { message: string }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const toast = useToast();
  const saved = params.get("saved");
  const shown = useRef<string | null>(null);

  useEffect(() => {
    if (!saved) {
      shown.current = null;
      return;
    }
    if (shown.current === saved) return;
    shown.current = saved;
    toast.success(message);
    const t = setTimeout(() => window.history.replaceState(null, "", pathname), 1500);
    return () => clearTimeout(t);
  }, [saved, pathname, message, toast]);

  return null;
}
