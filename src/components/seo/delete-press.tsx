"use client";

import { deletePress } from "@/app/(app)/seo/actions";
import { TrashIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";

export function DeletePressButton({ id }: { id: string }) {
  const toast = useToast();
  async function remove() {
    if (!window.confirm("Delete this press release and its tracked links? This can't be undone.")) return;
    const r = await deletePress(id);
    if (r?.error) toast.error(r.error);
  }
  return (
    <button type="button" className="btn-quiet btn-sm" onClick={remove}>
      <TrashIcon size={15} />
      Delete
    </button>
  );
}
