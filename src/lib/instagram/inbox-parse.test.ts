import { describe, expect, it } from "vitest";
import {
  DM_MAX_BYTES,
  checkCommentText,
  checkDmText,
  clipBytes,
  conversationIdSchema,
  findComment,
  graphIdSchema,
  needsDetails,
  parseComments,
  parseConversations,
  parseMedia,
  parseThread,
  replyWindow,
  utf8Bytes,
  windowLeft,
} from "./inbox-parse";

const me = { igUserId: "17841400000000001", username: "htg_shop" };
const customer = { id: "6200000000000001", username: "golf_dad" };
const ours = { id: me.igUserId, username: me.username };
const msg = (id: string, at: string, from: { id: string; username: string }, text = "hi") => ({
  id,
  created_time: at,
  from,
  to: { data: [from === customer ? ours : customer] },
  message: text,
});

describe("conversations", () => {
  it("finds the customer, the last message and their last message, newest conversation first", () => {
    const body = {
      data: [
        {
          id: "c1",
          updated_time: "2026-12-01T10:00:00+0000",
          participants: { data: [ours, customer] },
          messages: { data: [msg("m2", "2026-12-01T10:00:00+0000", ours, "Thanks!"), msg("m1", "2026-12-01T09:00:00+0000", customer, "Left-handed?")] },
        },
        { id: "c2", updated_time: "2026-12-01T11:00:00+0000", participants: { data: [{ id: "62", username: "other" }, ours] }, messages: { data: [] } },
        { nope: true },
      ],
    };
    const list = parseConversations(body, me);
    expect(list.map((c) => c.id)).toEqual(["c2", "c1"]);
    expect(list[1]).toMatchObject({
      username: "golf_dad",
      customerId: customer.id,
      last: { id: "m2", fromMe: true, text: "Thanks!" },
      lastCustomerAt: "2026-12-01T09:00:00.000Z",
    });
    expect(list[0]).toMatchObject({ username: "other", last: null, lastCustomerAt: null });
  });

  it("matches the account by username when Meta gives a different id", () => {
    const body = { data: [{ id: "c", messages: { data: [msg("m", "2026-12-01T09:00:00+0000", { id: "999", username: "HTG_shop" }, "hello")] } }] };
    expect(parseConversations(body, me)[0].last?.fromMe).toBe(true);
  });
});

describe("thread", () => {
  it("orders messages oldest first and finds the recipient from the messages when participants are missing", () => {
    const t = parseThread({ id: "c1", messages: { data: [msg("m2", "2026-12-01T10:00:00+0000", ours), msg("m1", "2026-12-01T09:00:00+0000", customer)] } }, me);
    expect(t?.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(t?.customerId).toBe(customer.id);
    expect(t?.lastCustomerAt).toBe("2026-12-01T09:00:00.000Z");
  });
  it("uses the detailed messages when they had to be read one by one", () => {
    const raw = { id: "c1", messages: { data: [{ id: "m1" }] } };
    expect(needsDetails(raw.messages.data[0])).toBe(true);
    expect(needsDetails(msg("m1", "2026-12-01T09:00:00+0000", customer))).toBe(false);
    const t = parseThread(raw, me, [msg("m1", "2026-12-01T09:00:00+0000", customer, "detail")]);
    expect(t?.messages[0]).toMatchObject({ text: "detail", fromMe: false });
  });
  it("keeps attachment-only messages with empty text", () => {
    const t = parseThread({ id: "c1", messages: { data: [{ id: "m1", created_time: "2026-12-01T09:00:00+0000", from: customer }] } }, me);
    expect(t?.messages[0].text).toBe("");
  });
});

describe("24-hour window", () => {
  const now = Date.parse("2026-12-02T08:00:00Z");
  it("is open for 24 hours after the customer's last message", () => {
    expect(replyWindow("2026-12-01T09:00:00.000Z", now)).toEqual({ open: true, closesAt: "2026-12-02T09:00:00.000Z" });
    expect(windowLeft("2026-12-02T09:00:00.000Z", now)).toBe("1 hour left");
    expect(windowLeft("2026-12-02T08:30:00.000Z", now)).toBe("30 minutes left");
  });
  it("is closed after 24 hours, or when no customer message is known, with a reason", () => {
    expect(replyWindow("2026-12-01T08:00:00.000Z", now)).toMatchObject({ open: false, reason: expect.stringMatching(/more than 24 hours ago/) });
    expect(replyWindow(null, now)).toMatchObject({ open: false, reason: expect.stringMatching(/can't be confirmed/) });
  });
});

describe("media and comments", () => {
  it("reads posts, uses the thumbnail for videos and keeps only http links", () => {
    const media = parseMedia({
      data: [
        { id: "1", caption: "Wedges", media_type: "IMAGE", media_url: "https://cdn.example/1.jpg", permalink: "https://www.instagram.com/p/A/", comments_count: 3, timestamp: "2026-11-30T12:00:00+0000" },
        { id: "2", media_type: "VIDEO", media_url: "https://cdn.example/2.mp4", thumbnail_url: "https://cdn.example/2.jpg", permalink: "javascript:alert(1)" },
      ],
    });
    expect(media[0]).toMatchObject({ imageUrl: "https://cdn.example/1.jpg", commentsCount: 3, at: "2026-11-30T12:00:00.000Z" });
    expect(media[1]).toMatchObject({ imageUrl: "https://cdn.example/2.jpg", permalink: null, caption: "", commentsCount: 0 });
  });
  it("reads comments newest first with replies oldest first, hidden state and our own", () => {
    const comments = parseComments(
      {
        data: [
          { id: "10", text: "Nice", username: "a", timestamp: "2026-11-30T10:00:00+0000", hidden: false },
          {
            id: "11",
            text: "Which grind?",
            username: "b",
            timestamp: "2026-11-30T11:00:00+0000",
            hidden: true,
            like_count: 2,
            replies: { data: [{ id: "13", text: "Thanks", username: "htg_shop", timestamp: "2026-11-30T13:00:00+0000" }, { id: "12", text: "C grind", username: "htg_shop", timestamp: "2026-11-30T12:00:00+0000" }] },
          },
        ],
      },
      me,
    );
    expect(comments.map((c) => c.id)).toEqual(["11", "10"]);
    expect(comments[0]).toMatchObject({ hidden: true, likeCount: 2, fromMe: false });
    expect(comments[0].replies.map((r) => [r.id, r.fromMe])).toEqual([["12", true], ["13", true]]);
    const all = [{ ...parseMedia({ data: [{ id: "1" }] })[0], comments, commentsError: null }];
    expect(findComment(all, "12")).toMatchObject({ comment: { id: "12" }, parent: { id: "11" } });
    expect(findComment(all, "10")).toMatchObject({ parent: null });
    expect(findComment(all, "99")).toBeNull();
  });
});

describe("what the team sends", () => {
  it("limits direct messages to 1,000 UTF-8 bytes", () => {
    expect(checkDmText("  hello  ")).toEqual({ ok: true, text: "hello" });
    expect(checkDmText("   ")).toEqual({ ok: false, error: "Write a reply first." });
    expect(checkDmText("é".repeat(500)).ok).toBe(true);
    expect(checkDmText("é".repeat(501))).toMatchObject({ ok: false, error: expect.stringMatching(/1,000 bytes.*1,002/) });
  });
  it("limits comment replies to 2,200 characters", () => {
    expect(checkCommentText("⛳".repeat(2200)).ok).toBe(true);
    expect(checkCommentText("a".repeat(2201)).ok).toBe(false);
  });
  it("cuts by bytes without splitting a character", () => {
    const s = `${"a".repeat(DM_MAX_BYTES - 1)}é`;
    const cut = clipBytes(s, DM_MAX_BYTES);
    expect(utf8Bytes(cut)).toBeLessThanOrEqual(DM_MAX_BYTES);
    expect(cut.endsWith("a")).toBe(true);
  });
  it("accepts Meta's id shapes only", () => {
    expect(conversationIdSchema.safeParse("aWdfZAG06MTpJR01lc3NhZA2VUaHJlYWQ6=").success).toBe(true);
    expect(conversationIdSchema.safeParse("../me/accounts").success).toBe(false);
    expect(conversationIdSchema.safeParse("a/b").success).toBe(false);
    expect(graphIdSchema.safeParse("17890000000000001").success).toBe(true);
    expect(graphIdSchema.safeParse("17890?hide=true").success).toBe(false);
  });
});
