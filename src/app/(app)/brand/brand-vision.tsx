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
            Markdown: <code className="rounded bg-surface px-1"># Heading</code>,{" "}
            <code className="rounded bg-surface px-1">- bullet</code>,{" "}
            <code className="rounded bg-surface px-1">**bold**</code>, tables with pipes.
          </p>
        </div>
        <textarea
          name="content"
          aria-label="Brand vision markdown"
          defaultValue={content}
          rows={30}
          spellCheck
          className="field font-mono text-[0.8125rem] leading-relaxed"
        />
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] flex flex-wrap items-center gap-3 rounded-lg border border-line bg-paper/95 px-3 py-3 backdrop-blur lg:bottom-4">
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
    <div className="grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-14">
      <aside className="hidden lg:block">
        <nav aria-label="Brand vision sections" className="sticky top-8">
          <p className="eyebrow mb-3">Contents</p>
          <ol className="space-y-1.5 border-l border-line">
            {sections.map((s) => (
              <li key={s.text}>
                <a
                  href={`#${PREFIX}${slugify(s.text)}`}
                  className="-ml-px block border-l border-transparent pl-3 text-[0.8125rem] leading-snug text-muted hover:border-ink hover:text-ink"
                >
                  {s.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </aside>
      <div className="min-w-0">
        <div className="mb-6 flex justify-end lg:-mt-2">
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
