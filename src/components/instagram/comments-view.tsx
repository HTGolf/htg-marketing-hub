"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ExternalIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { COMMENT_MAX_CHARS, type IgComment, type MediaWithComments } from "@/lib/instagram/inbox-parse";
import { formatTeamDateTime } from "@/lib/instagram/time";
import { ReplyBox, postInbox } from "./inbox-shared";

/** Who on the team did what to a comment from the hub (from instagram_outbox), by comment id. */
export type CommentActivity = Record<string, string>;

function HideButton({ comment, disabled, onDone }: { comment: IgComment; disabled: string | null; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  if (comment.fromMe) return null;
  return (
    <button
      type="button"
      className="btn-quiet btn-sm"
      disabled={busy || Boolean(disabled)}
      title={disabled ?? (comment.hidden ? "Show this comment to everyone again." : "Hide this comment from public view. Nothing is deleted; Show puts it back.")}
      data-testid="comment-hide"
      onClick={async () => {
        setBusy(true);
        key.current ??= crypto.randomUUID();
        try {
          const r = await postInbox("/api/instagram/inbox/comments/hide", { commentId: comment.id, hide: !comment.hidden, key: key.current });
          key.current = null;
          if (r.ok) {
            toast.success(comment.hidden ? "Comment shown" : "Comment hidden");
            onDone();
          } else toast.error(r.error);
        } catch {
          toast.error("Network error. Try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Saving…" : comment.hidden ? "Show" : "Hide"}
    </button>
  );
}

function CommentRow({
  comment,
  reply,
  activity,
  open,
  onToggle,
  setupMessage,
  aiReason,
  onChanged,
}: {
  comment: IgComment;
  reply: boolean;
  activity: CommentActivity;
  open: boolean;
  onToggle: () => void;
  setupMessage: string | null;
  aiReason: string | null;
  onChanged: () => void;
}) {
  const toast = useToast();
  return (
    <div className={reply ? "border-l border-line pl-3" : ""} data-testid="comment" data-comment-id={comment.id} data-hidden={comment.hidden ? "true" : "false"}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[0.875rem] font-semibold text-fg">@{comment.username}</span>
        {comment.fromMe ? <span className="chip" data-tone="brand">You</span> : null}
        {comment.hidden ? (
          <span className="chip" data-tone="warn" data-testid="comment-hidden">
            Hidden
          </span>
        ) : null}
        <span className="text-[0.75rem] text-muted">{comment.at ? formatTeamDateTime(comment.at) : ""}</span>
      </div>
      <p className={`mt-0.5 text-[0.9375rem] leading-snug break-words whitespace-pre-wrap ${comment.hidden ? "text-muted" : "text-fg"}`}>{comment.text || "(no text)"}</p>
      {activity[comment.id] ? <p className="mt-0.5 text-[0.6875rem] text-muted">{activity[comment.id]}</p> : null}
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {!comment.fromMe ? (
          <button type="button" className="btn-quiet btn-sm" aria-expanded={open} data-testid="comment-reply-open" onClick={onToggle} disabled={comment.hidden && !reply}>
            {open ? "Cancel" : "Reply"}
          </button>
        ) : null}
        <HideButton comment={comment} disabled={setupMessage} onDone={onChanged} />
      </div>
      {open ? (
        <div className="mt-2">
          <ReplyBox
            testId="comment-reply"
            label={`Public reply to @${comment.username}`}
            placeholder="Write a public reply…"
            sendLabel="Post reply"
            disabledReason={setupMessage}
            limit={{ max: COMMENT_MAX_CHARS, unit: "characters" }}
            draftBody={{ kind: "comment", commentId: comment.id }}
            aiReason={aiReason}
            autoFocus
            onSend={async (text, key) => {
              const r = await postInbox("/api/instagram/inbox/comments/reply", { commentId: comment.id, text, key });
              if (r.ok) {
                toast.success("Reply posted");
                onToggle();
                onChanged();
              }
              return r;
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Recent posts and their comments; reply publicly, hide or show. No deleting from the hub. */
export function CommentsView({ media, activity, setupMessage, aiReason }: { media: MediaWithComments[]; activity: CommentActivity; setupMessage: string | null; aiReason: string | null }) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const refresh = () => router.refresh();

  if (!media.length) {
    return (
      <p className="card px-5 py-4 text-[0.875rem] text-muted" data-testid="comments-empty">
        No posts yet.
      </p>
    );
  }
  return (
    <ul className="space-y-4" data-testid="comments-view">
      {media.map((m) => (
        <li key={m.id} className="card grid gap-4 p-4 sm:grid-cols-[7rem_minmax(0,1fr)] sm:p-5" data-testid="comment-media">
          <div className="flex gap-3 sm:block">
            <div className="h-20 w-20 shrink-0 overflow-hidden rounded-md bg-panel-2 sm:h-28 sm:w-28">
              {/* eslint-disable-next-line @next/next/no-img-element -- Instagram's CDN links expire; next/image would proxy them */}
              {m.imageUrl ? <img src={m.imageUrl} alt="" width={112} height={112} loading="lazy" className="h-full w-full object-cover" /> : null}
            </div>
            <div className="min-w-0 sm:mt-2">
              <p className="text-[0.75rem] text-muted">{m.at ? formatTeamDateTime(m.at) : ""}</p>
              {m.permalink ? (
                <a href={m.permalink} target="_blank" rel="noreferrer" className="btn-link mt-1 text-[0.8125rem]">
                  Open post <ExternalIcon size={13} />
                </a>
              ) : null}
            </div>
          </div>
          <div className="min-w-0">
            <p className="line-clamp-2 text-[0.875rem] break-words text-fg-2">{m.caption || "No caption"}</p>
            <p className="mt-1 text-[0.75rem] text-muted">
              {m.commentsCount === 1 ? "1 comment" : `${m.commentsCount.toLocaleString("en-US")} comments`}
              {m.comments.length && m.commentsCount > m.comments.reduce((n, c) => n + 1 + c.replies.length, 0) ? ` · showing the newest ${m.comments.length} threads` : ""}
            </p>
            {m.commentsError ? (
              <p className="mt-2 text-[0.8125rem] text-warn" data-testid="comments-error">
                {m.commentsError}
              </p>
            ) : null}
            {m.comments.length ? (
              <ul className="mt-3 space-y-4">
                {m.comments.map((c) => (
                  <li key={c.id} className="space-y-3">
                    <CommentRow
                      comment={c}
                      reply={false}
                      activity={activity}
                      open={openId === c.id}
                      onToggle={() => setOpenId(openId === c.id ? null : c.id)}
                      setupMessage={setupMessage}
                      aiReason={aiReason}
                      onChanged={refresh}
                    />
                    {c.replies.length ? (
                      <div className="ml-3 space-y-3">
                        {c.replies.map((r) => (
                          <CommentRow
                            key={r.id}
                            comment={r}
                            reply
                            activity={activity}
                            open={openId === r.id}
                            onToggle={() => setOpenId(openId === r.id ? null : r.id)}
                            setupMessage={setupMessage}
                            aiReason={aiReason}
                            onChanged={refresh}
                          />
                        ))}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
