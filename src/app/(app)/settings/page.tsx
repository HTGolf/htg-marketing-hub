import { Suspense } from "react";
import { signOut } from "@/app/login/actions";
import { CheckIcon, SignOutIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { FlashToast } from "@/components/ui/toast";
import { getSpendStatus, isAiConfigured } from "@/lib/ai/run";
import { formatBudget, formatShortDate, formatUsd, nextMonthStart, todayIso } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { saveCap } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

function Row({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid gap-5 border-t border-line py-8 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-12">
      <div>
        <h2 className="font-serif text-lg font-medium">{title}</h2>
        {hint ? <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted">{hint}</p> : null}
      </div>
      <div className="min-w-0 max-w-xl">{children}</div>
    </section>
  );
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const [spend, { data: auth }] = await Promise.all([
    getSpendStatus(supabase).catch(() => null),
    supabase.auth.getUser(),
  ]);
  const aiReady = isAiConfigured();
  const today = todayIso();

  return (
    <div className="max-w-5xl">
      <Suspense>
        <FlashToast message="Spend cap saved" />
      </Suspense>
      <PageHeader title="Settings" />

      <Row
        title="AI spend cap"
        hint="Generation pauses once this month's spend reaches the cap. The month runs on UTC and resets on the 1st."
      >
        {spend ? (
          <dl className="mb-6 grid grid-cols-2 divide-x divide-line rounded-lg border border-line">
            <div className="px-4 py-3.5">
              <dt className="eyebrow">Spent this month</dt>
              <dd className="mt-1.5 font-serif text-2xl tabular-nums">{formatUsd(spend.spentUsd)}</dd>
            </div>
            <div className="px-4 py-3.5">
              <dt className="eyebrow">Left</dt>
              <dd className="mt-1.5 font-serif text-2xl tabular-nums">{formatUsd(spend.remainingUsd)}</dd>
              <dd className="mt-1 text-[0.75rem] text-muted">Resets {formatShortDate(nextMonthStart(today))}</dd>
            </div>
          </dl>
        ) : null}
        <form action={saveCap} className="space-y-4">
          <div>
            <label htmlFor="cap" className="label">
              Monthly cap (USD)
            </label>
            <div className="relative max-w-56">
              <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">
                $
              </span>
              <input
                id="cap"
                name="cap"
                type="number"
                inputMode="decimal"
                min={0}
                step="1"
                required
                defaultValue={spend?.capUsd ?? 200}
                className="field pl-7 tabular-nums"
              />
            </div>
            <p className="hint">
              Currently {formatBudget(spend?.capUsd ?? 200)}. Set it to 0 to pause AI generation entirely.
            </p>
          </div>
          {error ? (
            <Banner tone="error" role="alert">
              {error}
            </Banner>
          ) : null}
          <SubmitButton pendingText="Saving…">Save cap</SubmitButton>
        </form>
      </Row>

      <Row title="AI connection" hint="The Anthropic key lives on the server only and is never sent to the browser.">
        {aiReady ? (
          <p className="flex items-center gap-2.5 text-[0.9375rem] text-ink">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ok-soft text-ok">
              <CheckIcon size={14} strokeWidth={2.2} />
            </span>
            Connected. Generation is available.
          </p>
        ) : (
          <Banner tone="warn">AI isn&apos;t connected yet. Add ANTHROPIC_API_KEY in Vercel and redeploy.</Banner>
        )}
      </Row>

      <Row title="Account">
        <p className="eyebrow">Signed in as</p>
        <p className="mt-1 text-[0.9375rem] text-ink">{auth.user?.email}</p>
        <form action={signOut} className="mt-4">
          <button className="btn-ghost btn-sm">
            <SignOutIcon size={15} />
            Sign out
          </button>
        </form>
      </Row>
    </div>
  );
}
