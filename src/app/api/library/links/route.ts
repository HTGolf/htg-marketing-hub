import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-route";
import { LIBRARY_SETUP_MESSAGE, MAX_LINKS } from "@/lib/library";
import { addFromLink, isMissingAssets, type LinkResult } from "@/lib/library-data";
import { checkItem, requireUser } from "@/lib/library-route";

// Up to 20 links of up to 50 MB each, three at a time.
export const maxDuration = 300;

const schema = z.object({
  links: z.array(z.string().trim().min(1).max(2000)).min(1).max(MAX_LINKS),
  itemId: z.string().max(60).nullish(),
});

/** Copies pasted Higgsfield result links into the library. Each link gets its own result. */
export async function POST(request: Request) {
  const c = await requireUser();
  if (!c.ok) return c.response;
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return jsonError(400, `Paste between 1 and ${MAX_LINKS} links.`);
  const itemId = await checkItem(c.supabase, parsed.data.itemId);
  if (itemId === false) return jsonError(400, "That item doesn't exist any more.");

  const { error } = await c.supabase.from("media_assets").select("id").limit(1);
  if (error) return isMissingAssets(error) ? jsonError(503, LIBRARY_SETUP_MESSAGE, "setup") : jsonError(500, "Couldn't add the links.");

  const links = [...new Set(parsed.data.links)];
  const results: LinkResult[] = new Array(links.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(3, links.length) }, async () => {
      while (next < links.length) {
        const i = next++;
        results[i] = await addFromLink(c.supabase, links[i], { itemId });
      }
    }),
  );
  return NextResponse.json({
    results: results.map((r) => (r.ok ? { link: r.link, ok: true } : { link: r.link, ok: false, error: r.error })),
  });
}
