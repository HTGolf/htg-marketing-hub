/** The HTG mark: a lit tile with the initials over a short red rule. */
export function Mark({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const box = size === "sm" ? "h-[34px] w-[34px] rounded-[10px] text-[0.6875rem]" : size === "lg" ? "h-12 w-12 rounded-[14px] text-[0.9375rem]" : "h-10 w-10 rounded-[12px] text-[0.8125rem]";
  return (
    <span
      aria-hidden
      className={`relative grid shrink-0 place-items-center border border-line-strong bg-gradient-to-br from-surface-3 to-surface font-bold tracking-[0.02em] text-fg shadow-[0_0_0_1px_rgb(0_0_0/0.5),0_8px_24px_-6px_var(--brand-glow)] ${box}`}
    >
      HT
      <span className="absolute inset-x-[22%] bottom-[17%] h-[2px] rounded-full bg-brand shadow-[0_0_8px_var(--brand-glow)]" />
    </span>
  );
}

/** Mark plus the product name, for the sign-in screens. */
export function Wordmark({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span className="flex items-center gap-3">
      <Mark size={size === "sm" ? "sm" : "md"} />
      <span className="flex flex-col leading-none">
        <span className="text-[0.625rem] font-semibold tracking-[0.2em] text-muted uppercase">Harry Taylor Golf</span>
        <span className={`mt-1.5 font-semibold tracking-[-0.02em] text-fg ${size === "sm" ? "text-[0.9375rem]" : "text-[1.0625rem]"}`}>
          Marketing Hub
        </span>
      </span>
    </span>
  );
}
