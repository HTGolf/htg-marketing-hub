import Link from "next/link";
import { NewItemForm } from "@/components/item/new-item-form";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/page-header";
import { createItem } from "../actions";

export const metadata = { title: "New item" };

export default async function NewItemPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  // Title problems are shown on the field itself; anything else goes in the banner.
  const titleError = error && /title/i.test(error) ? error : null;
  const formError = error && !titleError ? error : null;
  return (
    <div className="max-w-4xl">
      <Link href="/items" className="mb-5 inline-flex min-h-8 items-center gap-1.5 rounded-sm text-[0.84375rem] text-muted transition-colors hover:text-fg">
        <ArrowLeftIcon size={16} />
        Items
      </Link>
      <PageHeader
        title="New item"
        description="Only the title and the idea are needed. A fuller brief gives the Creative Director more to work with when you press Generate."
      />
      <NewItemForm action={createItem} titleError={titleError} formError={formError} />
    </div>
  );
}
