"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * Small anchored popover: a trigger button plus a panel that closes on Escape or an outside click.
 * The trigger keeps aria-expanded/aria-controls in sync.
 */
export function Popover({
  label,
  triggerClassName,
  triggerContent,
  disabled,
  align = "right",
  panelClassName = "w-[min(24rem,calc(100vw-2rem))]",
  testId,
  children,
}: {
  label?: string;
  triggerClassName: string;
  triggerContent: React.ReactNode;
  disabled?: boolean;
  align?: "left" | "right";
  panelClassName?: string;
  /** data-testid for the trigger; the panel gets `<testId>-panel`. */
  testId?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const triggerId = useId();
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => document.getElementById(triggerId)?.focus());
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        disabled={disabled}
        className={triggerClassName}
        data-testid={testId}
        onClick={() => setOpen((o) => !o)}
      >
        {triggerContent}
      </button>
      {open ? (
        <div
          id={panelId}
          data-testid={testId ? `${testId}-panel` : undefined}
          className={`card-solid absolute top-full z-40 mt-2 animate-fade-in p-4 text-left ${
            align === "right" ? "right-0" : "left-0"
          } ${panelClassName}`}
        >
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}
