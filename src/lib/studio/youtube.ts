import { z } from "zod";
const channel = z.object({ contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string() }) }) });
const upload = z.object({ contentDetails: z.object({ videoId: z.string() }) });
const video = z.object({
  id: z.string(),
  snippet: z.object({ title: z.string(), channelTitle: z.string(), publishedAt: z.string() }),
  statistics: z.object({
    viewCount: z.string().optional(),
    likeCount: z.string().optional(),
    commentCount: z.string().optional(),
  }),
});
export type Video = z.infer<typeof video>;

// Read public counts on demand. No user-provided URLs or persistent API data.
export async function recentVideos(handle: string, key: string) {
  async function list<T>(resource: string, params: Record<string, string>, schema: z.ZodType<T>) {
    const response = await fetch(
      "https://www.googleapis.com/youtube/v3/" + resource + "?" + new URLSearchParams(params),
      { headers: { "X-Goog-Api-Key": key }, cache: "no-store", signal: AbortSignal.timeout(8000) },
    );
    if (!response.ok) throw new Error("YouTube lookup failed");
    return z.object({ items: z.array(schema).default([]) }).parse(await response.json()).items;
  }
  const [account] = await list("channels", { part: "contentDetails", forHandle: handle }, channel);
  if (!account) return [];
  const uploads = await list(
    "playlistItems",
    { part: "contentDetails", maxResults: "20", playlistId: account.contentDetails.relatedPlaylists.uploads },
    upload,
  );
  if (!uploads.length) return [];
  return list(
    "videos",
    { part: "snippet,statistics", id: uploads.map((u) => u.contentDetails.videoId).join(",") },
    video,
  );
}
