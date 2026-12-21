import { describe, it, expect, vi } from "vitest";
import { newItemSchema } from "@/lib/ai/schemas";
import { engagement, examples, observation, compare, experiment, benchmarks } from "./research";
import { frames, split, lengthOf, type Clip } from "./timeline";
import { recentVideos } from "./youtube";

describe("studio", () => {
  it("matches by product, tactic and channel, ignoring duplicate URLs and stale measurements", () => {
    const posts = ["HTG", "Harry Taylor Golf", "HTG", "Rival", "Rival", "Rival"].map((brand, i) => ({
      id: String(i),
      data: { ...examples[0], brand, url: "https://example.com/" + i, views: 100, comments: 0, likes: i < 3 ? 1 : 4 },
    }));
    const extra = [
      { id: "7", data: { ...posts[0].data, likes: 75, observed: "2026-01-01" } },
      { id: "8", data: { ...posts[0].data, url: "https://example.com/8", product: "Brand" as const } },
      { id: "9", data: { ...posts[0].data, url: "https://example.com/9", channel: "TikTok" as const } },
    ];
    expect(benchmarks([...posts, ...extra], "Rival", "YouTube")[0]).toMatchObject({
      delta: 3,
      ready: true,
      us: { measured: 3 },
    });
    expect(benchmarks(posts.slice(1), "", "YouTube")[0].ready).toBe(false);
    expect(benchmarks(posts, "Other", "YouTube")).toEqual([]);
  });
  it("transforms each original pitch to a valid shoot plan with attribution", () => {
    for (const o of examples) {
      const row = observation.parse(o);
      const plan = newItemSchema.parse(experiment(row));
      expect(plan.idea).toContain(o.url);
      expect(plan.brief?.goal).toContain(o.metric.toLowerCase());
    }
  });
  it("rejects unsafe or invalid research", () => {
    for (const url of ["bad", "javascript:alert(1)", "https://name:password@site.example"]) {
      expect(observation.safeParse({ ...examples[0], url }).success).toBe(false);
    }
    expect(observation.safeParse({ ...examples[0], views: -1 }).success).toBe(false);
  });
  it("preserves unknown counts and actual zeros when comparing formats", () => {
    const base = { ...examples[0], views: 100, likes: 0, comments: 0 };
    expect(engagement({ ...base, views: 0 })).toBeNull();
    expect(engagement({ ...base, likes: null })).toBeNull();
    const rows = [null, 0, 4, 6, 100].map((likes, i) => ({ id: String(i), data: { ...base, likes } }));
    expect(compare(rows).formats[0]).toMatchObject({ median: 5, measured: 4, n: 5 });
    expect(compare(rows).gaps[0].n).toBe(5);
  });
  it("splits inside the trimmed interval without changing the original", () => {
    const c = { start: 3, end: 6, id: "a" } as Clip;
    expect(frames(c)).toBe(90);
    const parts = split([c], 0, 4, "b");
    expect(parts.map((p) => [p.start, p.end])).toEqual([
      [3, 4],
      [4, 6],
    ]);
    expect(lengthOf(parts)).toEqual(3);
    expect(c.end).toBe(6);
    expect(split([c], 0, 2, "b")).toEqual([c]);
  });
  it("uses public uploads with a fixed API host and keeps missing stats absent", async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ items: [{ contentDetails: { relatedPlaylists: { uploads: "uploads" } } }] }),
      )
      .mockResolvedValueOnce(Response.json({ items: [{ contentDetails: { videoId: "id" } }] }))
      .mockResolvedValueOnce(
        Response.json({
          items: [
            {
              id: "id",
              snippet: { channelTitle: "Golf", title: "Test", publishedAt: "2026-01-01" },
              statistics: { viewCount: "50" },
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", mock);
    try {
      const rows = await recentVideos("@golf", "test-key");
      expect(rows[0].statistics).toEqual({ viewCount: "50" });
      for (const [url] of mock.mock.calls) {
        expect(new URL(url).host).toBe("www.googleapis.com");
        expect(url).not.toContain("test-key");
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
