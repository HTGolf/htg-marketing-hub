/** HTG wordmark: a red rule, the brand name in tracked caps and the product name in serif. */
export function Wordmark({ tone = "light", size = "md" }: { tone?: "light" | "dark"; size?: "sm" | "md" }) {
  const dark = tone === "dark";
  return (
    <span className="flex items-center gap-3">
      <span aria-hidden className={`w-[3px] self-stretch rounded-full bg-brand ${size === "sm" ? "min-h-7" : "min-h-9"}`} />
      <span className="flex flex-col leading-none">
        <span
          className={`text-[0.625rem] font-semibold tracking-[0.22em] uppercase ${dark ? "text-night-muted" : "text-muted"}`}
        >
          Harry Taylor Golf
        </span>
        <span
          className={`mt-1 font-serif font-medium tracking-[-0.01em] ${size === "sm" ? "text-[1.0625rem]" : "text-xl"} ${
            dark ? "text-night-fg" : "text-ink"
          }`}
        >
          Marketing Hub
        </span>
      </span>
    </span>
  );
}
