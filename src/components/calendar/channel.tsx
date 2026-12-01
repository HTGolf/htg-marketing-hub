import type { Channel } from "@/lib/constants";

/**
 * Static class names so Tailwind can see them. Colours come from the --ch-* tokens in globals.css.
 * `bar` tints a month-board bar with the channel colour (see .ch-bar); text on it is --fg, above 12:1.
 * Shoots are a solid light bar rather than brand red: red is kept for primary actions.
 */
export const CHANNEL_STYLE: Record<Channel | "Shoot", { dot: string; rule: string; bar: string }> = {
  "Social ads": {
    dot: "bg-ch-social-ads",
    rule: "border-l-ch-social-ads",
    bar: "ch-bar [--c:var(--ch-social-ads)]",
  },
  "Google and search ads": {
    dot: "bg-ch-search-ads",
    rule: "border-l-ch-search-ads",
    bar: "ch-bar [--c:var(--ch-search-ads)]",
  },
  "TV ads": {
    dot: "bg-ch-tv-ads",
    rule: "border-l-ch-tv-ads",
    bar: "ch-bar [--c:var(--ch-tv-ads)]",
  },
  Email: {
    dot: "bg-ch-email",
    rule: "border-l-ch-email",
    bar: "ch-bar [--c:var(--ch-email)]",
  },
  "Organic social": {
    dot: "bg-ch-organic-social",
    rule: "border-l-ch-organic-social",
    bar: "ch-bar [--c:var(--ch-organic-social)]",
  },
  "Other promotion": {
    dot: "bg-ch-other",
    rule: "border-l-ch-other",
    bar: "ch-bar [--c:var(--ch-other)]",
  },
  Shoot: { dot: "bg-ch-shoot", rule: "border-l-ch-shoot", bar: "bg-ch-shoot text-ch-shoot-fg hover:bg-fg" },
};

export function ChannelDot({ channel, className = "" }: { channel: Channel | "Shoot"; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${CHANNEL_STYLE[channel].dot} ${className}`}
    />
  );
}
