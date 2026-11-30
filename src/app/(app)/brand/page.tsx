import { createClient } from "@/lib/supabase/server";
import { saveBrandVision } from "./actions";

export const dynamic = "force-dynamic";

export default async function BrandPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { saved, error } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("brand_vision").select("content,updated_at").maybeSingle();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Brand vision</h1>
        <p className="text-sm text-muted">
          Markdown. The Creative Director and Brand Guardian read this on every run, so edits take effect
          immediately.
          {data?.updated_at ? ` Last updated ${new Date(data.updated_at).toLocaleString("en-US")}.` : ""}
        </p>
      </div>
      <form action={saveBrandVision} className="space-y-3">
        <textarea
          name="content"
          aria-label="Brand vision markdown"
          defaultValue={data?.content ?? ""}
          rows={28}
          className="field font-mono"
        />
        {error ? <p className="text-sm text-brand-strong">{error}</p> : null}
        {saved ? <p className="text-sm text-ok">Saved.</p> : null}
        <button className="btn-primary">Save brand vision</button>
      </form>
    </div>
  );
}
