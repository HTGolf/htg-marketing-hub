"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { savePress } from "@/app/(app)/seo/actions";
import { CopyIcon, DownloadIcon, PlusIcon, SparkIcon, TrashIcon } from "@/components/ui/icons";
import { Banner, SectionHeading } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { formatTimestamp } from "@/lib/format";
import { BODY_WORDS, HEADLINE_MAX, PRESS_CHECKLIST, pressPlainText, reviewFlags, slugify, wordCount, type PressRelease } from "@/lib/seo/press";

type Fields = Pick<PressRelease, "topic" | "headline" | "subheadline" | "dateline" | "body" | "boilerplate" | "contact" | "anchors" | "keywords">;

const pick = (r: PressRelease): Fields => ({
  topic: r.topic,
  headline: r.headline,
  subheadline: r.subheadline,
  dateline: r.dateline,
  body: r.body,
  boilerplate: r.boilerplate,
  contact: r.contact,
  anchors: r.anchors ?? [],
  keywords: r.keywords ?? [],
});

/**
 * Editable press release. The model is called only by "Draft with AI"; everything else here is local editing,
 * saving, copying and downloading.
 */
export function PressEditor({ release, itemTitle, aiReady, siteReady }: { release: PressRelease; itemTitle: string | null; aiReady: boolean; siteReady: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<Fields>(pick(release));
  const [draftedAt, setDraftedAt] = useState(release.drafted_at);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"draft" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<boolean[]>(PRESS_CHECKLIST.map(() => false));

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => {
    setF((prev) => ({ ...prev, [k]: v }));
    setDirty(true);
  };
  const words = wordCount(f.body);
  const flags = useMemo(() => reviewFlags(f.body), [f.body]);
  const plain = pressPlainText(f);
  const placeholders = [...new Set(plain.match(/\[[A-Z][A-Z0-9 ,.'&/-]*\]/g) ?? [])];

  async function draft() {
    if (draftedAt && !window.confirm("Replace the headline, body, links and keywords with a new AI draft? Your edits to those fields will be lost.")) return;
    setBusy("draft");
    setError(null);
    if (dirty) {
      const saved = await savePress(release.id, { topic: f.topic });
      if (saved.error) {
        setBusy(null);
        return setError(saved.error);
      }
    }
    const res = await fetch(`/api/seo/press/${release.id}/draft`, { method: "POST" }).catch(() => null);
    setBusy(null);
    const body = await res?.json().catch(() => null);
    if (!res || !res.ok) return setError(typeof body?.error === "string" ? body.error : "The draft failed. Please try again.");
    const r = body.release as PressRelease;
    setF(pick(r));
    setDraftedAt(r.drafted_at);
    setDirty(false);
    toast.success("Draft ready. Check every fact and fill the placeholders.");
    router.refresh();
  }

  async function save() {
    setBusy("save");
    const r = await savePress(release.id, { ...f, keywords: f.keywords.filter(Boolean), anchors: f.anchors.filter((a) => a.text || a.url) });
    setBusy(null);
    if (r.error) return setError(r.error);
    setError(null);
    setDirty(false);
    toast.success("Press release saved");
    router.refresh();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(plain);
      toast.success("Copied. Paste it into BrandPush.");
    } catch {
      toast.error("Couldn't copy automatically. Open “Plain text” below and copy it by hand.");
    }
  }

  function download() {
    const blob = new Blob([plain], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${slugify(f.headline || f.topic)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="space-y-8" data-testid="press-editor">
      <section className="card grid gap-4 p-5 sm:p-6">
        <div>
          <label htmlFor="topic" className="label">
            What&apos;s the news?
          </label>
          <textarea id="topic" rows={3} className="field" maxLength={2000} value={f.topic} onChange={(e) => set("topic", e.target.value)} />
          {itemTitle ? <p className="hint">Also uses the item &ldquo;{itemTitle}&rdquo; and its brief.</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-secondary" onClick={draft} disabled={!aiReady || busy !== null} data-testid="draft-ai">
            <SparkIcon size={16} />
            {busy === "draft" ? "Drafting…" : draftedAt ? "Redraft with AI" : "Draft with AI"}
          </button>
          <p className="text-[0.75rem] text-muted" data-testid="draft-meta">
            {!aiReady
              ? "AI isn't connected yet. You can still write the release by hand."
              : draftedAt
                ? `Drafted ${formatTimestamp(draftedAt)}. Saved; opening this page never calls the AI.`
                : "One call on the cheapest model, about a cent. Runs only when you press the button."}
          </p>
        </div>
        {!siteReady ? <p className="text-[0.75rem] text-muted">Link suggestions need the site audit set up (SEO_SITE_URL).</p> : null}
        {error ? (
          <Banner tone="error" role="alert">
            {error}
          </Banner>
        ) : null}
      </section>

      <section aria-labelledby="release-title">
        <SectionHeading id="release-title" title="Release" aside={dirty ? "Unsaved changes" : undefined} />
        <div className="card grid gap-4 p-5 sm:p-6">
          <Field id="headline" label="Headline" count={`${f.headline.length} / ${HEADLINE_MAX}`} over={f.headline.length > HEADLINE_MAX}>
            <input id="headline" className="field" maxLength={300} value={f.headline} onChange={(e) => set("headline", e.target.value)} />
          </Field>
          <Field id="subheadline" label="Subheadline">
            <input id="subheadline" className="field" maxLength={500} value={f.subheadline} onChange={(e) => set("subheadline", e.target.value)} />
          </Field>
          <Field id="dateline" label="Dateline">
            <input id="dateline" className="field" maxLength={200} value={f.dateline} onChange={(e) => set("dateline", e.target.value)} />
          </Field>
          <Field id="body" label="Body" count={`${words} words (aim for ${BODY_WORDS[0]} to ${BODY_WORDS[1]})`} over={Boolean(f.body) && (words < BODY_WORDS[0] || words > BODY_WORDS[1])}>
            <textarea id="body" rows={16} className="field" maxLength={20000} value={f.body} onChange={(e) => set("body", e.target.value)} />
          </Field>
          <Field id="boilerplate" label="About Harry Taylor Golf">
            <textarea id="boilerplate" rows={4} className="field" maxLength={3000} value={f.boilerplate} onChange={(e) => set("boilerplate", e.target.value)} />
          </Field>
          <Field id="contact" label="Media contact">
            <input id="contact" className="field" maxLength={1000} value={f.contact} onChange={(e) => set("contact", e.target.value)} />
          </Field>
          <Field id="keywords" label="Keywords (comma separated)">
            <input
              id="keywords"
              className="field"
              value={f.keywords.join(", ")}
              onChange={(e) => set("keywords", e.target.value.split(",").map((k) => k.trimStart()).slice(0, 10))}
            />
          </Field>
          <div>
            <p className="label">Suggested links</p>
            <ul className="space-y-2" data-testid="anchors">
              {f.anchors.map((a, i) => (
                <li key={i} className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
                  <input aria-label={`Link ${i + 1} text`} className="field" value={a.text} maxLength={80} onChange={(e) => set("anchors", f.anchors.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                  <input aria-label={`Link ${i + 1} address`} className="field" value={a.url} onChange={(e) => set("anchors", f.anchors.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                  <button type="button" className="btn-quiet btn-sm px-2" aria-label={`Remove link ${i + 1}`} onClick={() => set("anchors", f.anchors.filter((_, j) => j !== i))}>
                    <TrashIcon size={15} />
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="btn-ghost btn-sm mt-2" onClick={() => set("anchors", [...f.anchors, { text: "", url: "" }])} disabled={f.anchors.length >= 10}>
              <PlusIcon size={14} />
              Add link
            </button>
            <p className="hint">Only pages on your own site. Use plain, natural link text (e.g. &ldquo;junior golf sets&rdquo;).</p>
          </div>
          <div className="flex flex-wrap gap-2.5 border-t border-line pt-4">
            <button type="button" className="btn-primary" onClick={save} disabled={busy !== null} data-testid="save-press">
              {busy === "save" ? "Saving…" : "Save"}
            </button>
            <button type="button" className="btn-secondary" onClick={copy} data-testid="copy-press">
              <CopyIcon size={15} />
              Copy for BrandPush
            </button>
            <button type="button" className="btn-ghost" onClick={download} data-testid="download-press">
              <DownloadIcon size={15} />
              Download .txt
            </button>
          </div>
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card p-5 sm:p-6" aria-labelledby="review-title" data-testid="press-review">
          <h2 id="review-title" className="panel-title">
            Before you send
          </h2>
          {placeholders.length ? (
            <p className="mt-3 text-[0.8125rem] text-warn">
              Still to fill: {placeholders.join(", ")}
            </p>
          ) : (
            <p className="mt-3 text-[0.8125rem] text-good">No placeholders left.</p>
          )}
          {flags.length ? (
            <>
              <p className="mt-3 text-[0.8125rem] text-fg-2">Check these sentences against the facts (numbers or strong claims):</p>
              <ul className="mt-1.5 space-y-1 text-[0.8125rem] text-muted">
                {flags.map((s, i) => (
                  <li key={i}>&ldquo;{s}&rdquo;</li>
                ))}
              </ul>
            </>
          ) : null}
          <ul className="mt-4 space-y-2" data-testid="press-checklist">
            {PRESS_CHECKLIST.map((c, i) => (
              <li key={i}>
                <label className="flex items-start gap-2.5 text-[0.8125rem] text-fg-2">
                  <input type="checkbox" className="mt-0.5 accent-brand" checked={checked[i]} onChange={() => setChecked((p) => p.map((v, j) => (j === i ? !v : v)))} />
                  {c}
                </label>
              </li>
            ))}
          </ul>
        </section>
        <details className="card p-5 sm:p-6">
          <summary className="panel-title cursor-pointer">Plain text (what gets copied)</summary>
          <pre className="mt-3 max-h-[28rem] overflow-auto text-[0.8125rem] leading-relaxed whitespace-pre-wrap text-fg-2" data-testid="plain-text">
            {plain}
          </pre>
        </details>
      </div>
    </div>
  );
}

function Field({ id, label, count, over, children }: { id: string; label: string; count?: string; over?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="label">
          {label}
        </label>
        {count ? <span className={`text-[0.75rem] tabular-nums ${over ? "text-warn" : "text-muted"}`}>{count}</span> : null}
      </div>
      {children}
    </div>
  );
}
