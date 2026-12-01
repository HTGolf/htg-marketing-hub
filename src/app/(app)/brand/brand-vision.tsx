"use client";

import { useState } from "react";
import { PencilIcon } from "@/components/ui/icons";
import { Banner } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { Markdown, parseMarkdown, slugify } from "@/lib/markdown";
import { saveBrandVision } from "./actions";

const PREFIX = "bv-";

export function BrandVision({ content, error }: { content: string; error?: string }) {
  // Start in edit mode after a failed save so the text can be fixed straight away.
  const [editing, setEditing] = useState(Boolean(error));
  const sections = parseMarkdown(content).filter((b) => b.type === "heading" && b.level === 2) as {
    type: "heading";
    text: string;
  }[];

  if (editing) {
    return (
      <form action={saveBrandVision} className="space-y-4">
        {error ? (
          <Banner tone="error" role="alert">
            {error}
          </Banner>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            Markdown: <code className="kbd font-mono"># Heading</code>,{" "}
            <code className="kbd font-mono">- bullet</code>,{" "}
            <code className="kbd font-mono">**bold**</code>, tables with pipes.
          </p>
        </div>
        <textarea
          name="content"
          aria-label="Brand vision markdown"
          defaultValue={content}
          rows={30}
          spellCheck
          className="field min-h-[60vh] font-mono text-[0.8125rem] leading-relaxed"
        />
        <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] flex flex-wrap items-center gap-3 rounded-xl border border-line-strong bg-surface-2 px-3 py-3 shadow-pop lg:bottom-4">
          <SubmitButton pendingText="Saving…">Save brand vision</SubmitButton>
          <button type="button" className="btn-quiet" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <span className="text-[0.8125rem] text-muted">Applies to the next generation.</span>
        </div>
      </form>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
      <aside className="hidden lg:block">
        <nav aria-label="Brand vision sections" className="sticky top-[6.25rem]">
          <p className="eyebrow mb-3">Contents</p>
          <ol className="space-y-0.5 border-l border-line">
            {sections.map((s) => (
              <li key={s.text}>
                <a
                  href={`#${PREFIX}${slugify(s.text)}`}
                  className="-ml-px block border-l-2 border-transparent py-1.5 pl-3.5 text-[0.8125rem] leading-snug text-muted transition-colors duration-150 hover:border-brand-hi hover:text-fg"
                >
                  {s.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </aside>
      <div className="card min-w-0 p-5 sm:p-8 lg:p-12">
        <div className="mb-6 flex justify-end lg:-mt-4 lg:-mr-4">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(true)}>
            <PencilIcon size={15} />
            Edit
          </button>
        </div>
        {content.trim() ? (
          <Markdown source={content} className="md" shift={1} idPrefix={PREFIX} />
        ) : (
          <p className="text-sm text-muted">No brand vision yet. Use Edit to add one.</p>
        )}
      </div>
    </div>
  );
}
