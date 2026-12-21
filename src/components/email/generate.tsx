"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { SparkIcon } from "@/components/ui/icons";
import { renderEmail, type Draft } from "@/lib/email/model";
import { MAX_BLOCKS } from "@/lib/email/blocks";

export function Generate({
  draft,
  index,
  brief,
  enabled,
  apply,
}: {
  draft: Draft;
  index: number;
  brief: string;
  enabled: boolean;
  apply: (proposal: Draft, single: boolean) => void;
}) {
  const [preview, setPreview] = useState<{ single: boolean; draft: Draft }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const blocks = draft.blocks ?? [];
  const tooMany = preview?.single && blocks.length + (preview.draft.blocks?.length ?? 0) > MAX_BLOCKS;
  async function generate(single: boolean) {
    setError("");
    setPending(true);
    try {
      const context = single
        ? [draft.subject, ...blocks.slice(Math.max(0, index - 3), index + 2).map((b) => b.text || b.alt)]
            .join("\n")
            .slice(0, 1800)
        : "";
      const res = await fetch("/api/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "compose", single, brief, context }),
      });
      const data = await res.json();
      if (!res.ok || !data.proposal) return setError(data.error || "Couldn’t generate a layout.");
      setPreview({ single, draft: data.proposal });
    } catch {
      setError("Check the connection and try again.");
    } finally {
      setPending(false);
    }
  }
  const disabled = !enabled || pending || brief.trim().length < 2;
  return (
    <>
      <button className="btn-primary btn-sm w-full" disabled={disabled} onClick={() => generate(false)}>
        <SparkIcon size={15} />
        Generate email
      </button>
      <button
        className="btn-secondary btn-sm w-full"
        disabled={disabled || blocks.length >= MAX_BLOCKS}
        onClick={() => generate(true)}
      >
        Generate section
      </button>
      <p className="hint">
        {pending
          ? "Luna is building the layout…"
          : enabled
            ? "Preview first. Sections use nearby copy and go below the selected block."
            : "Connect Luna in Settings to generate designs."}
      </p>
      {error && (
        <p role="alert" className="text-sm text-warn">
          {error}
        </p>
      )}
      {preview && (
        <Modal
          open
          wide
          title={preview.single ? "Review section" : "Review email"}
          onClose={() => setPreview(undefined)}
          description={
            preview.single
              ? "Insert below block " + (index + 1) + " and keep the rest of your design."
              : "Replaces the current design and keeps your audience. You can undo this change."
          }
          footer={
            <div className="flex flex-wrap justify-end gap-3">
              {tooMany && <p role="alert">Remove a few blocks to fit the 40-block limit.</p>}
              <button className="btn-secondary btn-sm" onClick={() => setPreview(undefined)}>
                Discard
              </button>
              <button
                className="btn-primary btn-sm"
                disabled={tooMany || !enabled}
                onClick={() => {
                  apply(preview.draft, preview.single);
                  setPreview(undefined);
                }}
              >
                {preview.single ? "Insert section" : "Use email"}
              </button>
            </div>
          }
        >
          {!preview.single && (
            <div className="mb-3">
              <strong>{preview.draft.subject}</strong>
              <p>{preview.draft.preheader}</p>
            </div>
          )}
          <iframe
            sandbox=""
            title="Luna design preview"
            className="mx-auto h-[52vh] w-full max-w-[600px]"
            srcDoc={renderEmail(preview.draft, "Business mailing address", "", "Alex").html}
          />
        </Modal>
      )}
    </>
  );
}
