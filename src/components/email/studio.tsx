"use client";

import { useState } from "react";
import { campaign, featured } from "@/lib/email/catalog";
import { TemplateGallery } from "./templates";
import { Designer } from "./designer";
import { useDesign } from "./use-design";
import { applyCopy, startDesign, template } from "@/lib/email/design";
import { Banner, SectionHeading } from "@/components/ui/page-header";
import { ArrowLeftIcon, PlusIcon } from "@/components/ui/icons";
import {
  audiences,
  draftSchema,
  problem,
  renderEmail,
  type Board,
  type Draft,
  type Campaign,
  type Setup,
} from "@/lib/email/model";
import { parseList, type List } from "@/lib/email/import";

const tabs = ["Design", "Review", "Campaigns", "Audience", "Setup"] as const;
type Tab = (typeof tabs)[number];
type Ref = { id: string; revision: number };
export function EmailStudio({
  localKey,
  initial,
  initialBrief,
  source,
  initialBoard,
  setup,
}: {
  localKey: string;
  initial: Draft;
  initialBrief: string;
  source: string;
  initialBoard: Board | null;
  setup: Setup;
}) {
  const [gallery, setGallery] = useState<"new" | "replace">();
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState<Tab>("Design");
  const [board, setBoard] = useState(initialBoard);
  const design = useDesign(source ? startDesign(initial) : campaign(featured));
  const { draft, step, canUndo, canRedo } = design;
  const [local, setLocal] = useState<Draft>();
  const [brief, setBrief] = useState(initialBrief);
  const [existing, setExisting] = useState<Ref>();
  const [saved, setSaved] = useState<Draft>();
  const dirty = draft !== saved;
  const [phone, setPhone] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const [due, setDue] = useState("");
  const [list, setList] = useState<List>("main");
  const [batch, setBatch] = useState<ReturnType<typeof parseList>>();
  const [block, setBlock] = useState("");
  const welcome = draft.segment === "welcome";
  const count = draft.segment === "welcome" ? 0 : (board?.counts[draft.segment] ?? 0);
  const issue = problem(draft);
  const canApprove =
    !!board && setup.live && setup.operator && !dirty && existing && !issue && (welcome ? setup.shopify : count > 0);
  const preview = renderEmail(draft, setup.address || "Business mailing address", "", "Alex");
  const change = (patch: Partial<Draft>, group?: string) => {
    design.update(patch, group);
    setNotice(undefined);
  };
  function show(next: Tab) {
    setTab(next);
    setNotice(undefined);
    if (next === "Campaigns") {
      try {
        const result = draftSchema.safeParse(JSON.parse(localStorage.getItem(localKey) ?? "null"));
        setLocal(result.success ? result.data : undefined);
      } catch {
        setLocal(undefined);
      }
    }
  }
  function open(value: Draft, ref?: Ref) {
    if (dirty && (canUndo || existing) && !confirm("Replace unsaved edits?")) return;
    const visual = startDesign(value);
    design.reset(visual);
    setExisting(ref);
    setBrief("");
    setSaved(ref && value.blocks ? visual : undefined);
    setDue("");
    show("Design");
    window.scrollTo(0, 0);
  }
  function save() {
    const parsed = draftSchema.safeParse(draft);
    if (!parsed.success) return tell("Check the design. " + parsed.error.issues[0].message);
    if (board) {
      void run({ op: "save", draft, existing }, "Draft saved.");
      return;
    }
    try {
      const old = localStorage.getItem(localKey);
      if (old && old !== JSON.stringify(saved) && !confirm("Replace the draft saved in this browser?")) return;
      localStorage.setItem(localKey, JSON.stringify(draft));
      setLocal(draft);
      setSaved(draft);
      tell("Saved in this browser. Open Campaigns to restore the draft.", true);
    } catch {
      tell("Couldn’t save in this browser. Check available storage.");
    }
  }
  function tell(text: string, ok = false) {
    setNotice({ ok, text });
  }
  async function run(input: Record<string, unknown>, message: string) {
    setBusy(true);
    setNotice(undefined);
    try {
      const response = await fetch("/api/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) return tell(result.error || "Request failed.");
      if ("board" in result) setBoard(result.board);
      if (result.saved) {
        setExisting(result.saved);
        setSaved(draft);
      }
      if (result.copy) change(applyCopy(draft, result.copy));
      if (input.op === "approve") {
        setTab("Campaigns");
        design.reset(template("Blank"));
        setSaved(undefined);
        setExisting(undefined);
        setDue("");
        setBrief("");
      }
      if (input.op === "import") setBatch(undefined);
      if (input.op === "block") setBlock("");
      tell(message, true);
    } catch {
      tell("Check the connection and refresh to confirm the result.");
    } finally {
      setBusy(false);
    }
  }
  function approve() {
    if (!canApprove) return;
    const time = due ? new Date(due) : null;
    if (!welcome && time && !(time.getTime() > Date.now())) return tell("Choose a future time.");
    if (
      confirm(
        welcome
          ? "Activate this welcome email for future Shopify signups?"
          : "Queue “" +
              draft.subject +
              "” for " +
              count +
              " subscribers in “" +
              audiences[draft.segment] +
              "” " +
              (time ? "after " + time.toLocaleString() : "on the next delivery run") +
              "?",
      )
    ) {
      void run(
        { op: "approve", ...existing, expected: count, due: welcome ? null : time?.toISOString() || null },
        welcome ? "Welcome email activated." : "Campaign queued.",
      );
    }
  }
  function field(key: "subject" | "preheader", label: string, limit: number, placeholder = "", rows = 0) {
    const props = {
      className: "field",
      value: draft[key],
      placeholder,
      maxLength: limit,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change({ [key]: e.target.value }),
    };
    return (
      <label className="block">
        <span className="label">{label}</span>
        {rows ? <textarea {...props} rows={rows} /> : <input {...props} />}
      </label>
    );
  }
  const feedback = notice && (
    <Banner tone={notice.ok ? "ok" : "error"} role="status">
      {notice.text}
    </Banner>
  );
  const stats = board?.counts;
  return (
    <>
      {gallery && (
        <TemplateGallery
          storageKey={localKey + ":favorites"}
          replace={gallery === "replace"}
          close={() => setGallery(undefined)}
          choose={(value) => {
            if (gallery === "new") open(value);
            else change({ ...value, segment: draft.segment });
            setGallery(undefined);
            setVersion((n) => n + 1);
          }}
        />
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Email studio</h1>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-quiet btn-sm" onClick={() => show("Setup")}>
            <span className={"size-2 rounded-full " + (setup.live && board ? "bg-good" : "bg-warn")} />
            {setup.live && board ? "SES enabled" : "Draft mode"}
          </button>
          <button className="btn-secondary btn-sm" disabled={busy} onClick={() => setGallery("new")}>
            <PlusIcon size={15} />
            New campaign
          </button>
        </div>
      </div>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <div className="flex gap-4 overflow-x-auto border-b border-line">
          {tabs.map((t) => (
            <button
              key={t}
              aria-current={tab === t ? "page" : undefined}
              onClick={() => show(t)}
              className={
                "border-b-2 pb-2 text-[13px] font-semibold whitespace-nowrap " +
                (tab === t ? "border-brand-hi text-fg" : "border-transparent text-muted hover:text-fg")
              }
            >
              {t}
            </button>
          ))}
        </div>
        {tab !== "Review" && feedback}
        {tab === "Design" && (
          <Designer
            key={version}
            rowsKey={localKey + ":rows"}
            browse={() => setGallery("replace")}
            {...{ draft, canUndo, canRedo, brief, setBrief, setup, save, dirty, busy }}
            source={source && brief === initialBrief ? source : ""}
            step={(redo) => {
              step(redo);
              setNotice(undefined);
            }}
            update={change}
            review={() => show("Review")}
            write={() => void run({ op: "write", brief }, "Draft ready for review.")}
          />
        )}
        {tab === "Review" && (
          <div className="grid items-start gap-6 lg:grid-cols-[1fr_0.96fr]">
            <div className="min-w-0 space-y-5">
              <section className="card space-y-4 p-5">
                <SectionHeading
                  title="Inbox"
                  aside={
                    <button className="btn-link" onClick={() => show("Design")}>
                      <ArrowLeftIcon size={14} />
                      Back to design
                    </button>
                  }
                />
                {field("subject", "Subject line", 140, "Give golfers a reason to open")}
                {field("preheader", "Preview text", 180, "The second line in the inbox")}
              </section>
              <section className="card space-y-4 p-5">
                <SectionHeading
                  title="Amazon SES delivery"
                  aside={welcome ? "New opt-ins" : board ? count + " eligible" : "List offline"}
                />
                <label className="block">
                  <span className="label">Audience</span>
                  <select
                    className="field"
                    value={draft.segment}
                    onChange={(e) => change({ segment: e.target.value as Draft["segment"] })}
                  >
                    {Object.entries(audiences).map(([key, value]) => (
                      <option key={key} value={key}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                {welcome ? (
                  <p className="hint">
                    Send once when a new Shopify subscriber opts in after activation. CSV imports never trigger it.
                  </p>
                ) : (
                  <label className="block">
                    <span className="label">Schedule in your local time · optional</span>
                    <input
                      className="field"
                      type="datetime-local"
                      value={due}
                      onChange={(e) => setDue(e.target.value)}
                    />
                  </label>
                )}
                <p className="hint">
                  Send a test to your own inbox first. After approval, the Hub sends one message per subscriber from
                  your verified HTG address. Opt-outs, bounces and complaints block future sends.
                </p>
                {!board ? (
                  <p className="hint">
                    {issue && <strong className="block text-warn">{issue}</strong>}Local drafts stay in this browser.
                    Connect shared storage in{" "}
                    <button className="underline" onClick={() => show("Setup")}>
                      Setup
                    </button>{" "}
                    to schedule campaigns.
                  </p>
                ) : (
                  <p className="hint">
                    {issue ||
                      (dirty
                        ? "Save the reviewed draft before scheduling."
                        : !setup.live || !setup.operator
                          ? "Check delivery access in Setup."
                          : welcome
                            ? "Only one welcome email can be active."
                            : "Leave the time blank for the next delivery run.")}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button className="btn-secondary btn-sm" disabled={!dirty} onClick={save}>
                    {board ? "Save draft" : "Save locally"}
                  </button>
                  <button
                    className="btn-ghost btn-sm"
                    disabled={!setup.operator || !setup.test || !!issue}
                    onClick={() => run({ op: "test", draft }, "Test accepted for your signed-in address.")}
                  >
                    Send test to me
                  </button>
                  <button className="btn-primary btn-sm" disabled={!canApprove} onClick={approve}>
                    {welcome ? "Activate welcome" : due ? "Schedule" : "Queue campaign"}
                  </button>
                </div>
                {feedback}
              </section>
            </div>
            <section id="inbox-preview" className="card min-w-0 scroll-mt-20 p-4 lg:sticky lg:top-20">
              <SectionHeading
                title="Inbox preview"
                aside={
                  <button className="btn-quiet btn-sm" onClick={() => setPhone(!phone)}>
                    {phone ? "Desktop" : "Mobile"}
                  </button>
                }
              />
              <div className="mb-4 flex items-center gap-3 rounded-lg bg-panel-2 p-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand font-serif text-lg text-white">
                  HT
                </span>
                <div className="min-w-0 text-sm">
                  <strong>Harry Taylor Golf</strong>
                  <p className="truncate">{preview.subject || "Your subject line"}</p>
                  <p className="truncate text-xs text-muted">{draft.preheader || "Preview text"}</p>
                </div>
              </div>
              <iframe
                title="Email preview"
                sandbox=""
                referrerPolicy="no-referrer"
                srcDoc={preview.html}
                className={
                  "mx-auto block h-[56vh] min-h-96 w-full rounded-lg bg-white " + (phone ? "max-w-[340px]" : "")
                }
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted">Sample recipient · Alex</span>
                <button
                  className="btn-link"
                  disabled={!!issue}
                  onClick={async () => {
                    let html = preview.html;
                    const sources = new Set(
                      Array.from(html.matchAll(/src="(\/email-assets\/[a-z0-9.-]+)"/g), (m) => m[1]),
                    );
                    try {
                      for (const src of sources) {
                        const response = await fetch(src);
                        if (!response.ok) throw Error();
                        const blob = await response.blob();
                        const data = await new Promise<string>((resolve, reject) => {
                          const reader = new FileReader();
                          reader.onload = () => resolve(String(reader.result));
                          reader.onerror = reject;
                          reader.readAsDataURL(blob);
                        });
                        html = html.replaceAll('src="' + src + '"', 'src="' + data + '"');
                      }
                    } catch {
                      return tell("Couldn’t load the product photos. Try downloading again.");
                    }
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
                    a.download = "htg-preview.html";
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                  }}
                >
                  Download preview
                </button>
              </div>
              {busy && (
                <p className="hint" role="status">
                  Working…
                </p>
              )}
              {notice && (
                <p role="status" className={notice.ok ? "hint" : "field-error"}>
                  {notice.text}
                </p>
              )}
            </section>
          </div>
        )}
        {tab === "Campaigns" && (
          <section>
            <SectionHeading
              title="Recent campaigns"
              aside={
                <button className="btn-link" onClick={() => run({ op: "refresh" }, "Status refreshed.")}>
                  Refresh status
                </button>
              }
            />
            {local && (
              <div className="card mb-4 flex flex-wrap justify-between gap-4 p-5">
                <div>
                  <p className="eyebrow">This browser</p>
                  <p className="mt-1 wrap-anywhere">{local.subject || "Untitled draft"}</p>
                </div>
                <button className="btn-secondary btn-sm" onClick={() => open(local)}>
                  Open local draft
                </button>
                <button
                  className="btn-quiet btn-sm"
                  onClick={() => {
                    if (confirm("Delete this browser copy?")) {
                      localStorage.removeItem(localKey);
                      setLocal(undefined);
                      if (!board) setSaved(undefined);
                    }
                  }}
                >
                  Forget local draft
                </button>
              </div>
            )}
            {!local && !board?.campaigns.length && (
              <p className="card p-6 text-sm text-muted">
                {board
                  ? "Your saved drafts and delivery results will appear here."
                  : "Connect storage in Setup to load campaigns."}
              </p>
            )}
            {board?.campaigns.map((c) => (
              <CampaignRow
                key={c.id}
                c={c}
                open={open}
                stop={
                  setup.operator
                    ? () => {
                        if (confirm("Stop future deliveries? Messages already in flight may still arrive."))
                          void run({ op: "stop", id: c.id }, "Stopped future deliveries.");
                      }
                    : undefined
                }
              />
            ))}
          </section>
        )}
        {tab === "Audience" && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {(
                [
                  ["all", "Subscribers"],
                  ["buyers", "Past buyers"],
                  ["prelaunch", "Pre-launch"],
                  ["blocked", "Suppressed"],
                  ["unknown", "No consent"],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="card p-4">
                  <p className="text-sm text-muted">{v}</p>
                  <strong className="text-2xl">{stats?.[k] ?? "—"}</strong>
                </div>
              ))}
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="card space-y-4 p-5">
                <SectionHeading title="Import from Klaviyo" />
                <p className="hint">
                  Start with the full suppression export, then use current list exports. Only explicit subscribers
                  qualify. Suppressions stay blocked across imports.
                </p>
                <select
                  aria-label="List type"
                  className="field"
                  value={list}
                  onChange={(e) => {
                    setList(e.target.value as List);
                    setBatch(undefined);
                    setNotice(undefined);
                  }}
                >
                  <option value="main">Email list</option>
                  <option value="prelaunch">Pre-launch list</option>
                  <option value="suppressions">Suppress every address</option>
                </select>
                <input
                  aria-label="Klaviyo CSV"
                  type="file"
                  accept=".csv"
                  className="field file:mr-4 file:font-semibold"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    setBatch(undefined);
                    setNotice(undefined);
                    if (!f) return;
                    if (f.size > 20000000) return tell("Split files larger than 20 MB.");
                    setBusy(true);
                    try {
                      setBatch(parseList(await f.text(), list));
                    } catch (err) {
                      tell(err instanceof Error ? err.message : "Check your file.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
                {batch && (
                  <>
                    <p className="text-sm" role="status">
                      {batch.subscribed} subscribed · {batch.blocked} suppressed · {batch.unknown} without consent ·{" "}
                      {batch.invalid} invalid · {batch.duplicates} duplicates
                    </p>
                    <p className="hint">
                      Local preview before matching existing suppressions. Import up to 10,000 unique addresses per
                      file.
                    </p>
                    <button
                      className="btn-primary"
                      disabled={!board || !setup.operator || !batch.contacts.length || batch.contacts.length > 10000}
                      onClick={() => {
                        if (
                          confirm(
                            "Import " + batch.contacts.length + " contacts? Suppressions are permanent in the Hub.",
                          )
                        )
                          void run(
                            { op: "import", contacts: batch.contacts },
                            "Import complete. Counts reflect existing suppressions.",
                          );
                      }}
                    >
                      Import contacts
                    </button>
                  </>
                )}
              </section>
              <section className="card space-y-4 p-5">
                <SectionHeading title="Suppress an address" />
                <p className="hint">Stop future marketing emails, including campaigns already queued.</p>
                <input
                  type="email"
                  className="field"
                  aria-label="Address to suppress"
                  value={block}
                  onChange={(e) => setBlock(e.target.value)}
                  placeholder="golfer@example.com"
                />
                <button
                  className="btn-secondary"
                  disabled={!board || !setup.operator || !block.trim()}
                  onClick={() => {
                    if (confirm("Permanently suppress this address in the Hub?"))
                      void run({ op: "block", email: block.trim() }, "Address suppressed.");
                  }}
                >
                  Suppress address
                </button>
              </section>
            </div>
            {!setup.operator && (
              <Banner tone="info">Preview files locally. An email operator can import or suppress addresses.</Banner>
            )}
          </>
        )}
        {tab === "Setup" && (
          <section className="card divide-y divide-line p-6">
            <SectionHeading title="Email connections" />
            {(
              [
                [
                  setup.storage,
                  "Shared drafts and audience",
                  "Apply migrations 0016 for campaigns, 0017 for public image storage and 0018 for SES. Configure the service role.",
                ],
                [setup.ai, "Luna", "Uses the Hub’s AI connection and monthly budget. Check Settings to connect."],
                [
                  setup.operator,
                  "Email operator",
                  "Add your Supabase user ID to EMAIL_OPERATOR_IDS to manage audiences and approve sends.",
                ],
                [
                  setup.test,
                  "Test delivery",
                  "Connect Amazon SES, a verified From address, public Hub URL and business mailing address.",
                ],
                [setup.shopify, "Shopify signups", "Connect Shopify consent updates to /api/email/shopify."],
                [
                  setup.live,
                  "Live delivery",
                  "Confirm SES production access, sending quotas, feedback queue, public unsubscribe URL and scheduler before enabling EMAIL_LIVE.",
                ],
              ] as const
            ).map(([ok, label, hint]) => (
              <div className="flex items-start justify-between gap-4 py-4" key={label}>
                <div>
                  <strong>{label}</strong>
                  <p className="hint">{hint}</p>
                </div>
                <span className={"shrink-0 text-sm " + (ok ? "text-good" : "text-muted")}>
                  {ok ? "Configured" : "Off"}
                </span>
              </div>
            ))}
            <p className="hint pt-4">
              These checks show configuration only. Follow docs/email.md to verify delivery before leaving Klaviyo.
            </p>
          </section>
        )}
      </fieldset>
    </>
  );
}
function CampaignRow({ c, open, stop }: { c: Campaign; open: (draft: Draft, ref?: Ref) => void; stop?: () => void }) {
  const pending = c.total - c.accepted - c.failed - c.skipped;
  const done = c.state === "scheduled" && !pending;
  return (
    <article className="card mb-3 flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="min-w-0">
        <p className="eyebrow">
          {done ? "Finished" : c.state} · {audiences[c.draft.segment]}
        </p>
        <h3 className="mt-1 font-semibold wrap-anywhere">{c.draft.subject}</h3>
        {c.starts_at && (
          <p className="hint">
            {new Date(c.starts_at).toLocaleString()} · {c.total} recipients · {c.accepted} accepted · {c.delivered}{" "}
            delivered · {c.bounced} bounces · {c.complained} complaints · {c.opted_out} opt-outs · {c.failed} failed ·{" "}
            {c.skipped} skipped
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <button
          className="btn-secondary btn-sm"
          onClick={() => open(c.draft, c.state === "draft" ? { id: c.id, revision: c.revision } : undefined)}
        >
          {c.state === "draft" ? "Edit" : "Duplicate"}
        </button>
        {stop && !done && ["scheduled", "active"].includes(c.state) && (
          <button className="btn-danger btn-sm" onClick={stop}>
            Stop
          </button>
        )}
      </div>
    </article>
  );
}
