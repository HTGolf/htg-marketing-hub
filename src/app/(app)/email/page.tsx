import { requireUser } from "@/lib/supabase/server";
import { isAiConfigured } from "@/lib/ai/run";
import { getProduct } from "@/lib/products/shopify-products";
import { emailSetup, loadBoard } from "@/lib/email/server";
import { emptyDraft } from "@/lib/email/model";
import { EmailStudio } from "@/components/email/studio";
import { z } from "zod";

export const metadata = { title: "Email" };
export default async function Email({ searchParams }: { searchParams: Promise<{ item?: string; product?: string }> }) {
  const { supabase, user } = await requireUser();
  const { item, product } = await searchParams;
  const board = await loadBoard().catch(() => null);
  const draft = { ...emptyDraft };
  let brief = "",
    source = "";
  if (item && z.guid().safeParse(item).success) {
    const { data } = await supabase.from("marketing_items").select("title,idea,concept").eq("id", item).maybeSingle();
    if (data) {
      source = data.title;
      brief = [data.title, data.idea, data.concept?.key_message, data.concept?.call_to_action]
        .filter(Boolean)
        .join("\n")
        .slice(0, 8000);
      draft.headline = data.title.slice(0, 140);
    }
  } else if (product && typeof product === "string") {
    const p = await getProduct(product).catch(() => null);
    if (p?.url && ["ACTIVE", "UNLISTED"].includes(p.status)) {
      source = p.title;
      brief = p.title + "\n" + p.description;
      draft.headline = p.title.slice(0, 140);
      draft.url = p.url;
      draft.button = "View product";
      draft.image = p.images[0]?.url || "";
    }
  }
  return (
    <EmailStudio
      localKey={"htg-email-v1:" + user.id}
      key={item || product || "new"}
      initial={draft}
      initialBrief={brief}
      source={source || (item || product ? "Source unavailable. Start a fresh email." : "")}
      initialBoard={board}
      setup={{ ...emailSetup(user.id), ai: isAiConfigured(), storage: !!board }}
    />
  );
}
