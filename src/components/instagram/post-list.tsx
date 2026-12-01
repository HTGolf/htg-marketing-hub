import Link from "next/link";
import { SectionHeading } from "@/components/ui/page-header";
import { RATIO_VALUE, truncateCaption } from "@/lib/instagram/rules";
import { formatTeamDateTime } from "@/lib/instagram/time";
import type { PostStatus, PostView } from "@/lib/instagram/types";
import { CroppedImage } from "./ig-preview";
import { PostStatusChip } from "./shared";

const GROUPS: { key: string; title: string; statuses: PostStatus[]; empty: string }[] = [
  { key: "draft", title: "Drafts", statuses: ["draft"], empty: "No drafts. Start a new post to write one." },
  { key: "scheduled", title: "Scheduled", statuses: ["scheduled", "publishing"], empty: "Nothing scheduled." },
  { key: "published", title: "Published", statuses: ["published"], empty: "Nothing published from the hub yet." },
  { key: "failed", title: "Failed", statuses: ["failed"], empty: "No failed posts." },
];

function when(p: PostView): string {
  if (p.status === "published" && p.publishedAt) return `Published ${formatTeamDateTime(p.publishedAt)}`;
  if ((p.status === "scheduled" || p.status === "publishing") && p.scheduledAt) {
    return `${formatTeamDateTime(p.scheduledAt)}${p.scheduledByName ? ` · approved by ${p.scheduledByName}` : ""}`;
  }
  return `Edited ${formatTeamDateTime(p.updatedAt)}`;
}

function PostCard({ post }: { post: PostView }) {
  const first = post.media[0];
  const caption = truncateCaption(post.caption, 90, 2);
  return (
    <Link href={`/instagram/${post.id}`} className="card flex gap-4 p-3.5 transition-colors hover:bg-panel-2" data-testid="ig-post-card" data-status={post.status}>
      <div className="relative w-20 shrink-0 self-start overflow-hidden rounded-sm bg-panel-2" style={{ aspectRatio: String(RATIO_VALUE[post.cropRatio]) }}>
        {first ? <CroppedImage image={{ url: first.url, crop: first.crop }} /> : null}
        {post.media.length > 1 ? (
          <span className="absolute top-1 right-1 rounded-full bg-scrim px-1.5 text-[0.625rem] font-semibold tabular-nums">{post.media.length}</span>
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <PostStatusChip status={post.status} />
          <span className="text-[0.75rem] text-muted">{post.format === "carousel" ? "Carousel" : "Feed photo"} · {post.cropRatio}</span>
        </div>
        <p className={`mt-1.5 text-[0.875rem] leading-snug break-words ${post.caption.trim() ? "text-fg" : "text-muted"}`}>
          {post.caption.trim() ? `${caption.text}${caption.truncated ? "…" : ""}` : "No caption yet"}
        </p>
        <p className="mt-1.5 text-[0.75rem] text-muted" data-testid="ig-post-when">
          {when(post)}
        </p>
        {post.status === "failed" && post.error ? <p className="mt-1 line-clamp-2 text-[0.75rem] text-bad">{post.error}</p> : null}
        {post.itemTitle ? <p className="mt-1 truncate text-[0.75rem] text-fg-2">Item: {post.itemTitle}</p> : null}
      </div>
    </Link>
  );
}

/** Posts grouped by status: drafts, scheduled (soonest first), published (newest first), failed. */
export function PostList({ posts }: { posts: PostView[] }) {
  return (
    <div className="space-y-10" data-testid="ig-post-list">
      {GROUPS.map((g) => {
        let list = posts.filter((p) => g.statuses.includes(p.status));
        if (g.key === "scheduled") list = [...list].sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? ""));
        if (g.key === "published") list = [...list].sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
        return (
          <section key={g.key} aria-labelledby={`ig-${g.key}`} data-testid={`ig-group-${g.key}`}>
            <SectionHeading id={`ig-${g.key}`} title={g.title} badge={list.length ? <span className="chip" data-tone="neutral">{list.length}</span> : null} />
            {list.length ? (
              <ul className="grid gap-3 md:grid-cols-2">
                {list.map((p) => (
                  <li key={p.id}>
                    <PostCard post={p} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="card px-5 py-4 text-[0.875rem] text-muted">{g.empty}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
