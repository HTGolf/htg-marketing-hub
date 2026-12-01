import type { PostStatus } from "@/lib/instagram/types";

export const STATUS_LABEL: Record<PostStatus, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Published",
  failed: "Failed",
};

const TONE: Record<PostStatus, string> = { draft: "neutral", scheduled: "brand", publishing: "warn", published: "good", failed: "bad" };

/** A post's status as a chip; colour adds to the word, never replaces it. */
export function PostStatusChip({ status }: { status: PostStatus }) {
  return (
    <span className="chip" data-tone={TONE[status]} data-testid="post-status" data-status={status}>
      {status === "publishing" ? <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" /> : null}
      {STATUS_LABEL[status]}
    </span>
  );
}

/** What the pages know about the Instagram connection (no tokens, ever). */
export interface ConnectionView {
  connected: boolean;
  username: string;
  pictureUrl: string | null;
  reason: string | null;
  quota: { used: number; total: number; windowHours: number } | null;
}

export const PLACEHOLDER_USERNAME = "your_account";

/** The connection as the pages show it: the account when connected, otherwise the reason. */
export function toConnectionView(
  c:
    | { status: "not_configured" | "error"; reason: string }
    | { status: "connected"; account: { username: string; pictureUrl: string | null }; quota: ConnectionView["quota"]; quotaError: string | null },
): ConnectionView {
  if (c.status !== "connected") return { connected: false, username: PLACEHOLDER_USERNAME, pictureUrl: null, reason: c.reason, quota: null };
  return { connected: true, username: c.account.username, pictureUrl: c.account.pictureUrl, reason: c.quotaError, quota: c.quota };
}
