import type { Channel } from "@/lib/constants";

/** Static class names so Tailwind can see them. Colours come from the --ch-* tokens in globals.css. */
export const CHANNEL_STYLE: Record<Channel | "Shoot", { dot: string; rule: string }> = {
  "Social ads": { dot: "bg-ch-social-ads", rule: "border-l-ch-social-ads" },
  "Google and search ads": { dot: "bg-ch-search-ads", rule: "border-l-ch-search-ads" },
  "TV ads": { dot: "bg-ch-tv-ads", rule: "border-l-ch-tv-ads" },
  Email: { dot: "bg-ch-email", rule: "border-l-ch-email" },
  "Organic social": { dot: "bg-ch-organic-social", rule: "border-l-ch-organic-social" },
  "Other promotion": { dot: "bg-ch-other", rule: "border-l-ch-other" },
  Shoot: { dot: "bg-brand", rule: "border-l-brand" },
};

export function ChannelDot({ channel, className = "" }: { channel: Channel | "Shoot"; className?: string }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${CHANNEL_STYLE[channel].dot} ${className}`} />;
}
