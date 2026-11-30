import { Suspense } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { FlashToast } from "@/components/ui/toast";
import { formatTimestamp } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { BrandVision } from "./brand-vision";

export const dynamic = "force-dynamic";
export const metadata = { title: "Brand" };

export default async function BrandPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("brand_vision").select("content,updated_at").maybeSingle();
  return (
    <div>
      <Suspense>
        <FlashToast message="Brand vision saved" />
      </Suspense>
      <PageHeader
        title="Brand vision"
        description={
          <>
            The Creative Director and Brand Guardian read this on every run, so changes take effect on the next
            generation.
            {data?.updated_at ? <> Last updated {formatTimestamp(data.updated_at)}.</> : null}
          </>
        }
      />
      <BrandVision key={`${error ?? ""}|${data?.updated_at ?? ""}`} content={data?.content ?? ""} error={error} />
    </div>
  );
}
