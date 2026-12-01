"use client";

import { useEffect, useRef } from "react";
import { CloseIcon } from "./icons";

/**
 * Centred dialog on desktop, bottom sheet on phones. Built on the native <dialog>, so focus is trapped
 * inside, Escape closes it and the page behind is inert. Focus returns to whatever opened it.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide = false,
  dismissible = true,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  /** When false, Escape and backdrop clicks are ignored (e.g. while saving). */
  dismissible?: boolean;
  testId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  useEffect(() => {
    if (open) return;
    const el = opener.current as HTMLElement | null;
    if (el && typeof el.focus === "function" && document.contains(el)) el.focus();
  }, [open]);

  const titleId = `${testId ?? "modal"}-title`;
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-testid={testId}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current && dismissible) onClose();
      }}
      className={`fixed inset-x-0 bottom-0 m-0 mt-auto hidden max-h-[92dvh] w-full max-w-none flex-col rounded-t-2xl border border-line-strong bg-surface-2 p-0 text-fg shadow-pop backdrop:bg-scrim backdrop:backdrop-blur-[6px] open:flex open:animate-fade-in sm:inset-0 sm:m-auto sm:max-h-[min(88dvh,52rem)] sm:rounded-2xl ${
        wide ? "sm:w-[min(56rem,calc(100vw-3rem))]" : "sm:w-[min(36rem,calc(100vw-3rem))]"
      }`}
    >
      {open ? (
        <>
          <header className="flex items-start gap-4 border-b border-line px-5 py-4 sm:px-6">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="text-[1.25rem] leading-tight font-[650] tracking-[-0.025em]">
                {title}
              </h2>
              {description ? <div className="mt-1 text-[0.8125rem] leading-relaxed text-muted">{description}</div> : null}
            </div>
            <button type="button" className="btn-quiet btn-icon -mr-2 -mt-1" aria-label="Close" onClick={onClose} disabled={!dismissible}>
              <CloseIcon size={18} />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
          {footer ? (
            <footer className="border-t border-line bg-surface px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-b-2xl sm:px-6">
              {footer}
            </footer>
          ) : null}
        </>
      ) : null}
    </dialog>
  );
}
