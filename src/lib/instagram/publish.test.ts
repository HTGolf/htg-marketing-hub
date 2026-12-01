import { beforeEach, describe, expect, it } from "vitest";
import { InstagramApiError, resetInstagramCache, type GraphClient } from "./graph";
import { publishPost, type PublishStore } from "./publish";
import type { MediaRow, PostRow, PostStatus } from "./types";

const POST: PostRow = {
  id: "p1", format: "feed", caption: "New wedges #golf", crop_ratio: "4:5", item_id: null, status: "scheduled",
  scheduled_at: "2026-12-02T17:00:00Z", scheduled_by: "u1", scheduled_by_name: "sam", approved_hash: "H",
  publishing_started_at: null, publish_requested_at: null, container_id: null, ig_media_id: null, permalink: null,
  published_at: null, published_via: null, published_by: null, published_by_name: null, error: null, created_by: "u1",
  created_by_name: "sam", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};
const media = (n: number): MediaRow[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `m${i}`, post_id: "p1", position: i, kind: "image", source: "upload", source_photo_id: null, source_path: `p1/src/${i}.jpg`,
    width: 1600, height: 1000, crop: null, final_path: `p1/final/${i}.jpg`, final_key: `k${i}`, ig_container_id: null, created_at: "2026-12-01T00:00:00Z",
  }));

function fakeStore(post: PostRow, rows: MediaRow[], hash = "H") {
  const state = { post: { ...post }, claims: 0, containers: new Map<string, string>() };
  const store: PublishStore = {
    async claim(_id, from: PostStatus[], patch) {
      if (!from.includes(state.post.status)) return null;
      state.claims += 1;
      Object.assign(state.post, patch);
      return { ...state.post };
    },
    async updatePublishing(_id, patch) {
      if (state.post.status === "publishing") Object.assign(state.post, patch);
    },
    media: async () => rows,
    finals: async (_p, m) => m,
    hash: () => hash,
    sign: async (paths) => new Map(paths.map((p) => [p, `https://storage.example/${p}?token=t`])),
    saveContainer: async (id, c) => void state.containers.set(id, c),
  };
  return { store, state };
}

type Call = { method: string; path: string; params: Record<string, string> };
function fakeClient(opts: { quota?: number; statuses?: string[]; publish?: "ok" | "error" | "error-but-published" } = {}) {
  const calls: Call[] = [];
  let n = 0;
  const statuses = [...(opts.statuses ?? ["IN_PROGRESS", "FINISHED"])];
  let published = false;
  const client: GraphClient = {
    async get<T>(path: string, params: Record<string, string> = {}) {
      calls.push({ method: "GET", path, params });
      if (path.endsWith("/content_publishing_limit")) return { data: [{ quota_usage: opts.quota ?? 1, config: { quota_total: 50, quota_duration: 86400 } }] } as T;
      if (params.fields === "permalink") return { permalink: "https://www.instagram.com/p/abc/" } as T;
      if (params.fields?.startsWith("status_code")) {
        if (published) return { status_code: "PUBLISHED" } as T;
        return { status_code: statuses.length > 1 ? statuses.shift() : statuses[0], status: "Error: 2207009" } as T;
      }
      throw new Error(`unexpected GET ${path}`);
    },
    async post<T>(path: string, params: Record<string, string>) {
      calls.push({ method: "POST", path, params });
      if (path.endsWith("/media")) return { id: `c${++n}` } as T;
      if (path.endsWith("/media_publish")) {
        if (opts.publish === "error") throw new InstagramApiError("Instagram didn't respond properly.", 500, 1, null);
        if (opts.publish === "error-but-published") {
          published = true;
          throw new InstagramApiError("Instagram took too long to answer.", 0, null, null);
        }
        return { id: "media-1" } as T;
      }
      throw new Error(`unexpected POST ${path}`);
    },
  };
  return { client, calls };
}

const req = { postId: "p1", from: ["scheduled" as const], via: "schedule" as const, by: { id: "u1", name: "sam" }, expectedHash: "H" };
const run = (store: PublishStore, client: GraphClient) => publishPost({ store, client, igUserId: "17", sleep: async () => {}, pollDelays: [1, 1, 1] }, req);

beforeEach(() => resetInstagramCache());

describe("publishPost", () => {
  it("publishes a feed photo: limit check, container with caption, wait, publish, permalink", async () => {
    const { store, state } = fakeStore(POST, media(1));
    const { client, calls } = fakeClient();
    const r = await run(store, client);
    expect(r).toEqual({ ok: true, mediaId: "media-1", permalink: "https://www.instagram.com/p/abc/" });
    expect(state.post.status).toBe("published");
    expect(state.post.publish_requested_at).toBeTruthy();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET 17/content_publishing_limit",
      "POST 17/media",
      "GET c1",
      "GET c1",
      "POST 17/media_publish",
      "GET media-1",
    ]);
    expect(calls[1].params).toEqual({ image_url: "https://storage.example/p1/final/0.jpg?token=t", caption: "New wedges #golf" });
    expect(calls[4].params).toEqual({ creation_id: "c1" });
  });

  it("publishes a carousel: one child per photo without captions, then the parent with the caption", async () => {
    const { store } = fakeStore({ ...POST, format: "carousel" }, media(3));
    const { client, calls } = fakeClient({ statuses: ["FINISHED"] });
    expect((await run(store, client)).ok).toBe(true);
    const creates = calls.filter((c) => c.path === "17/media").map((c) => c.params);
    expect(creates.slice(0, 3).every((p) => p.is_carousel_item === "true" && !p.caption)).toBe(true);
    expect(creates[3]).toEqual({ media_type: "CAROUSEL", children: "c1,c2,c3", caption: "New wedges #golf" });
  });

  it("can only be claimed once", async () => {
    const { store, state } = fakeStore(POST, media(1));
    const { client } = fakeClient();
    const [a, b] = await Promise.all([run(store, client), run(store, client)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(state.claims).toBe(1);
    const again = await run(store, client);
    expect(again).toMatchObject({ ok: false, claimed: false });
  });

  it("stops before any upload when the limit is used up or the post changed", async () => {
    const full = fakeStore(POST, media(1));
    const c1 = fakeClient({ quota: 50 });
    expect(await run(full.store, c1.client)).toMatchObject({ ok: false, posted: "no", error: expect.stringMatching(/limit is used up.*Nothing was posted/) });
    expect(c1.calls.some((c) => c.method === "POST")).toBe(false);
    expect(full.state.post.status).toBe("failed");

    const changed = fakeStore(POST, media(1), "OTHER");
    const c2 = fakeClient();
    expect(await run(changed.store, c2.client)).toMatchObject({ ok: false, error: expect.stringMatching(/changed after it was approved/) });
    expect(c2.calls.length).toBe(0);
  });

  it("fails cleanly when the container errors or never finishes (nothing posted)", async () => {
    const a = fakeStore(POST, media(1));
    expect(await run(a.store, fakeClient({ statuses: ["ERROR"] }).client)).toMatchObject({ ok: false, posted: "no", error: expect.stringMatching(/4:5 and 1.91:1/) });
    const b = fakeStore(POST, media(1));
    const slow = fakeClient({ statuses: ["IN_PROGRESS"] });
    expect(await run(b.store, slow.client)).toMatchObject({ ok: false, posted: "no", error: expect.stringMatching(/still processing/) });
    expect(slow.calls.some((c) => c.path.endsWith("media_publish"))).toBe(false);
  });

  it("after media_publish fails it asks the container: published counts, otherwise 'may have posted'", async () => {
    const a = fakeStore(POST, media(1));
    expect(await run(a.store, fakeClient({ publish: "error-but-published" }).client)).toMatchObject({ ok: true });
    expect(a.state.post.status).toBe("published");

    const b = fakeStore(POST, media(1));
    const r = await run(b.store, fakeClient({ publish: "error", statuses: ["IN_PROGRESS", "FINISHED", "IN_PROGRESS"] }).client);
    expect(r).toMatchObject({ ok: false, posted: "maybe", error: expect.stringMatching(/check the Instagram profile/) });
    expect(b.state.post.status).toBe("failed");
    expect(b.state.post.publish_requested_at).toBeTruthy();
    // A failed post is never picked up again by the cron (it only claims "scheduled").
    expect(await run(b.store, fakeClient().client)).toMatchObject({ ok: false, claimed: false });
  });

  it("refuses posts that break Instagram's rules before touching the API", async () => {
    const { store, state } = fakeStore({ ...POST, format: "carousel" }, media(1));
    const { client, calls } = fakeClient();
    expect(await run(store, client)).toMatchObject({ ok: false, error: expect.stringMatching(/at least 2 photos/) });
    expect(calls.length).toBe(0);
    expect(state.post.status).toBe("failed");
  });
});
