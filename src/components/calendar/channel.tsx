import type { Channel } from "@/lib/constants";

/**
 * Static class names so Tailwind can see them. Colours come from the --ch-* tokens in globals.css.
 * `bar` is the soft channel tint used for bars on the month board (ink text stays above 12:1 on every tint).
 * Shoots are ink rather than brand red: red is kept for primary actions.
 */
export const CHANNEL_STYLE: Record<Channel | "Shoot", { dot: string; rule: string; bar: string }> = {
  "Social ads": {
    dot: "bg-ch-social-ads",
    rule: "border-l-ch-social-ads",
    bar: "bg-[var(--ch-social-ads-soft)] hover:bg-[var(--ch-social-ads-hover)]",
  },
  "Google and search ads": {
    dot: "bg-ch-search-ads",
    rule: "border-l-ch-search-ads",
    bar: "bg-[var(--ch-search-ads-soft)] hover:bg-[var(--ch-search-ads-hover)]",
  },
  "TV ads": {
    dot: "bg-ch-tv-ads",
    rule: "border-l-ch-tv-ads",
    bar: "bg-[var(--ch-tv-ads-soft)] hover:bg-[var(--ch-tv-ads-hover)]",
  },
  Email: {
    dot: "bg-ch-email",
    rule: "border-l-ch-email",
    bar: "bg-[var(--ch-email-soft)] hover:bg-[var(--ch-email-hover)]",
  },
  "Organic social": {
    dot: "bg-ch-organic-social",
    rule: "border-l-ch-organic-social",
    bar: "bg-[var(--ch-organic-social-soft)] hover:bg-[var(--ch-organic-social-hover)]",
  },
  "Other promotion": {
    dot: "bg-ch-other",
    rule: "border-l-ch-other",
    bar: "bg-[var(--ch-other-soft)] hover:bg-[var(--ch-other-hover)]",
  },
  Shoot: { dot: "bg-ink", rule: "border-l-ink", bar: "bg-ink text-paper hover:bg-ink-2" },
};

export function ChannelDot({ channel, className = "" }: { channel: Channel | "Shoot"; className?: string }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${CHANNEL_STYLE[channel].dot} ${className}`} />;
}
