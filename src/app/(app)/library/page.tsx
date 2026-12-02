import { Library } from "@/components/library/library";
import { PageHeader } from "@/components/ui/page-header";
import { loadLibrary } from "@/lib/library-data";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const result = await loadLibrary(supabase, data.user?.id ?? null);
  return (
    <div>
      <PageHeader
        eyebrow="Higgsfield"
        title="Library"
        description="Every AI image and video the hub keeps, in one place. Download what you need, delete the ones that missed."
      />
      <Library
        initial={result.assets}
        items={result.items}
        setupNeeded={result.setupNeeded}
        truncated={result.truncated}
        loadError={result.error}
      />
    </div>
  );
}
