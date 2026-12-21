import Link from "next/link";
import { notFound } from "next/navigation";
import { DesignEditor, type DesignPhoto } from "@/components/instagram/design/design-editor";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { isImageGenerationConfigured } from "@/lib/images";
import { postView } from "@/lib/instagram/api";
import { designPaths } from "@/lib/instagram/design";
import { DESIGN_SETUP_MESSAGE, DesignMissingError, listTemplates, loadMediaDesign, signDesignPaths } from "@/lib/instagram/design-store";
import { INSTAGRAM_SETUP_MESSAGE, InstagramMissingError } from "@/lib/instagram/store";
import { PHOTO_BUCKET } from "@/lib/photos";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Design a slide" };

const REF_LIMIT = 60;

export default async function DesignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ media?: string; rebuild?: string }> }) {
  const { id } = await params;
  const { media: mediaParam, rebuild: rebuildParam } = await searchParams;
  const supabase = await createClient();
  let post;
  try {
    post = await postView(supabase, id);
  } catch (e) {
    if (e instanceof InstagramMissingError) {
      return (
        <div>
          <PageHeader title="Design a slide" />
          <Banner tone="info" role="status">
            {INSTAGRAM_SETUP_MESSAGE}
          </Banner>
        </div>
      );
    }
    throw e;
  }
  if (!post) notFound();

  const editing = post.media.find((m) => m.id === mediaParam && m.designed) ?? null;
  // A flat slide (uploaded or made elsewhere) to rebuild as layers in the brand fonts; saving replaces it.
  const rebuilding = editing ? null : (post.media.find((m) => m.id === rebuildParam && !m.designed && m.url) ?? null);
  let initial = null;
  let setupMissing = false;
  if (editing) {
    try {
      initial = await loadMediaDesign(supabase, post.id, editing.id);
    } catch (e) {
      if (e instanceof DesignMissingError) setupMissing = true;
      else throw e;
    }
  }
  const [{ templates, missing: templatesMissing }, { data: photoRows }, { data: items }] = await Promise.all([
    listTemplates(supabase),
    supabase.from("item_photos").select("id,item_id,storage_path,caption,status,created_at").eq("status", "ready").order("created_at", { ascending: false }).limit(REF_LIMIT),
    supabase.from("marketing_items").select("id,title").order("title", { ascending: true }).limit(500),
  ]);
  setupMissing = setupMissing || templatesMissing;

  const rows = (photoRows ?? []) as { id: string; item_id: string; storage_path: string | null; caption: string | null }[];
  const refUrls = new Map<string, string>();
  const refPaths = rows.map((r) => r.storage_path).filter((p): p is string => Boolean(p));
  if (refPaths.length) {
    const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(refPaths, 60 * 60);
    for (const d of data ?? []) if (d.path && d.signedUrl) refUrls.set(d.path, d.signedUrl);
  }
  const titles = Object.fromEntries(((items ?? []) as { id: string; title: string }[]).map((i) => [i.id, i.title]));
  const refs: DesignPhoto[] = rows
    .filter((r) => r.storage_path && refUrls.get(r.storage_path))
    .map((r) => ({ kind: "photo", id: r.id, url: refUrls.get(r.storage_path as string) as string, label: r.caption || titles[r.item_id] || "Reference photo", group: titles[r.item_id] ?? "Reference photos" }));
  const postPhotos: DesignPhoto[] = post.media
    .filter((m) => m.url)
    .map((m, i) => ({ kind: "media", id: m.id, url: m.url as string, label: `Slide ${i + 1}${m.designed ? " (designed)" : ""}`, group: "This post" }));

  const urls = await signDesignPaths(supabase, [...(initial ? designPaths(initial) : []), ...templates.flatMap((t) => designPaths(t.design))]);
  const current = editing ?? rebuilding;
  const slideNumber = current ? post.media.findIndex((m) => m.id === current.id) + 1 : post.media.length + 1;

  return (
    <div>
      <Link href={`/instagram/${post.id}`} className="link-arrow mb-4">
        <ArrowLeftIcon size={15} />
        Back to the post
      </Link>
      <PageHeader eyebrow="Instagram · Designer" title={editing ? `Edit slide ${slideNumber}` : rebuilding ? `Rebuild slide ${slideNumber} in the brand fonts` : `Design slide ${slideNumber}`} />
      {setupMissing ? (
        <Banner tone="info" role="status">
          <span data-testid="design-setup">{DESIGN_SETUP_MESSAGE} Until then you can design and download slides, but not save them to the post.</span>
        </Banner>
      ) : null}
      <DesignEditor
        post={{ id: post.id, ratio: post.cropRatio, status: post.status, itemId: post.itemId, mediaCount: post.media.length }}
        mediaId={current?.id ?? null}
        rebuild={rebuilding ? { mediaId: rebuilding.id, url: rebuilding.url as string, number: slideNumber } : null}
        initial={initial}
        urls={urls}
        templates={templates}
        postPhotos={postPhotos}
        refs={refs}
        items={(items ?? []) as { id: string; title: string }[]}
        imagesConfigured={isImageGenerationConfigured()}
        setupMissing={setupMissing}
      />
    </div>
  );
}
