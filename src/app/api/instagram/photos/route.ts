import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-route";
import { INSTAGRAM_BUCKET } from "@/lib/instagram/store";
import { PHOTO_BUCKET, SIGNED_URL_TTL } from "@/lib/photos";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** One photo the team already uploaded, for the composer's "Choose saved photos". */
export interface SavedPhoto {
  /** "item:<item photo id>" or "post:<instagram media id>". */
  ref: string;
  url: string;
  label: string;
  from: string;
  createdAt: string;
}

const LIMIT = 80;

type ItemRow = { id: string; item_id: string; caption: string; tag: string; source: string; storage_path: string; created_at: string };
type MediaRow = { id: string; post_id: string; source: string; source_path: string; created_at: string };

/**
 * Photos already in the hub: every item's reference photos (uploads and AI examples) and the photos of other
 * Instagram posts, newest first, with short-lived signed links. Read-only; adding one to a post copies it.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return jsonError(401, "Not signed in");
  const exclude = new URL(request.url).searchParams.get("exclude") ?? "";

  const [items, posts] = await Promise.all([
    supabase
      .from("item_photos")
      .select("id,item_id,caption,tag,source,storage_path,created_at")
      .eq("status", "ready")
      .not("storage_path", "is", null)
      .order("created_at", { ascending: false })
      .limit(LIMIT)
      .then(
        (r) => (r.error ? [] : ((r.data ?? []) as ItemRow[])),
        () => [] as ItemRow[],
      ),
    supabase
      .from("instagram_post_media")
      .select("id,post_id,source,source_path,created_at")
      .eq("source", "upload")
      .order("created_at", { ascending: false })
      .limit(LIMIT)
      .then(
        (r) => (r.error ? [] : ((r.data ?? []) as MediaRow[])),
        () => [] as MediaRow[],
      ),
  ]);
  const fromPosts = posts.filter((m) => m.post_id !== exclude);

  const titleIds = [...new Set(items.map((p) => p.item_id))];
  const [titles, itemUrls, postUrls, captions] = await Promise.all([
    titleIds.length
      ? supabase.from("marketing_items").select("id,title").in("id", titleIds).then((r) => new Map(((r.data ?? []) as { id: string; title: string }[]).map((t) => [t.id, t.title])))
      : new Map<string, string>(),
    signed(supabase, PHOTO_BUCKET, items.map((p) => p.storage_path)),
    signed(supabase, INSTAGRAM_BUCKET, fromPosts.map((m) => m.source_path)),
    fromPosts.length
      ? supabase
          .from("instagram_posts")
          .select("id,caption")
          .in("id", [...new Set(fromPosts.map((m) => m.post_id))])
          .then((r) => new Map(((r.data ?? []) as { id: string; caption: string }[]).map((p) => [p.id, p.caption])))
      : new Map<string, string>(),
  ]);

  const snippet = (s: string) => {
    const t = s.replace(/\s+/g, " ").trim();
    return t.length > 50 ? `${t.slice(0, 50)}…` : t;
  };
  const photos: SavedPhoto[] = [
    ...items.flatMap((p) => {
      const url = itemUrls.get(p.storage_path);
      return url
        ? [{ ref: `item:${p.id}`, url, label: p.caption.trim() || (p.source === "generated" ? "AI example" : p.tag), from: `Item: ${titles.get(p.item_id) ?? "untitled"}`, createdAt: p.created_at }]
        : [];
    }),
    ...fromPosts.flatMap((m) => {
      const url = postUrls.get(m.source_path);
      return url ? [{ ref: `post:${m.id}`, url, label: snippet(captions.get(m.post_id) ?? "") || "Instagram photo", from: "Instagram post", createdAt: m.created_at }] : [];
    }),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json({ photos });
}

async function signed(supabase: Awaited<ReturnType<typeof createClient>>, bucket: string, paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return out;
  const { data } = await supabase.storage.from(bucket).createSignedUrls(unique, SIGNED_URL_TTL);
  for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
  return out;
}
