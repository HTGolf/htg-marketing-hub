import { Suspense } from "react";
import { signOut } from "@/app/login/actions";
import { CheckIcon, SignOutIcon } from "@/components/ui/icons";
import { Banner, PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { FlashToast } from "@/components/ui/toast";
import { getSpendStatus, isAiConfigured } from "@/lib/ai/run";
import { imageProviderStatus } from "@/lib/images";
import { readHiggsfieldConfig } from "@/lib/images/higgsfield";
import { checkMeta, checkShopify } from "@/lib/metrics";
import type { ConnectionStatus } from "@/lib/metrics/types";
import { formatBudget, formatShortDate, formatUsd, nextMonthStart, todayIso } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { saveCap } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

function Row({ id, title, hint, children }: { id?: string; title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="card grid scroll-mt-24 gap-5 p-5 sm:p-7 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-12">
      <div>
        <h2 className="text-[1.0625rem] font-semibold tracking-[-0.02em]">{title}</h2>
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
  const [spend, { data: auth }, shopify, meta] = await Promise.all([
    getSpendStatus(supabase).catch(() => null),
    supabase.auth.getUser(),
    checkShopify(),
    checkMeta(),
  ]);
  const aiReady = isAiConfigured();
  const images = imageProviderStatus();
  const imagesStatus: ConnectionStatus = images.configured
    ? { source: "images", status: "connected", detail: `${images.name} · ${readHiggsfieldConfig().endpoint}`, auth: "Keys set; billed from its own balance" }
    : { source: "images", status: "not_connected", missing: images.missing };
  const today = todayIso();

  return (
    <div className="max-w-5xl space-y-3">
      <Suspense>
        <FlashToast message="Spend cap saved" />
      </Suspense>
      <PageHeader title="Settings" />

      <Row
        title="AI spend cap"
        hint="Generation pauses once this month's spend reaches the cap. The month runs on UTC and resets on the 1st."
      >
        {spend ? (
          <dl className="well mb-6 grid grid-cols-2 divide-x divide-line">
            <div className="px-4 py-4 sm:px-5">
              <dt className="eyebrow">Spent this month</dt>
              <dd className="num mt-2 text-[1.75rem] leading-none sm:text-[2rem]">{formatUsd(spend.spentUsd)}</dd>
            </div>
            <div className="px-4 py-4 sm:px-5">
              <dt className="eyebrow">Left</dt>
              <dd className="num mt-2 text-[1.75rem] leading-none sm:text-[2rem]">{formatUsd(spend.remainingUsd)}</dd>
              <dd className="mt-2 text-[0.78125rem] text-muted">Resets {formatShortDate(nextMonthStart(today))}</dd>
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
          <p className="flex items-center gap-3 text-[0.9375rem] text-fg">
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-good-line bg-good-wash text-good">
              <CheckIcon size={14} strokeWidth={2.2} />
            </span>
            Connected. Generation is available.
          </p>
        ) : (
          <Banner tone="warn">AI isn&apos;t connected yet. Add ANTHROPIC_API_KEY in Vercel and redeploy.</Banner>
        )}
      </Row>

      <Row
        id="connections"
        title="Connections"
        hint="Sales and ad numbers on Home. Keys are set as Vercel environment variables only and are never shown here."
      >
        <ul className="well divide-y divide-line" data-testid="connections">
          <Connection
            name="Shopify"
            status={shopify}
            envNames={["SHOPIFY_STORE_DOMAIN", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"]}
            altEnv="Older store-admin apps can use SHOPIFY_ADMIN_TOKEN instead of the client ID and secret."
          />
          <Connection name="Meta Ads" status={meta} envNames={["META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID"]} />
          <Connection
            name={`Image generator (${images.name})`}
            status={imagesStatus}
            envNames={images.envNames}
            altEnv="Makes the AI example photos on items. It has its own pay-as-you-go balance, separate from any subscription."
          />
        </ul>
        <p className="hint">
          Steps are in the README under &ldquo;Connecting Shopify and Meta&rdquo; and &ldquo;Image generator&rdquo;. After changing a variable,
          redeploy.
        </p>
      </Row>

      <Row title="Account">
        <p className="eyebrow">Signed in as</p>
        <p className="mt-1.5 text-[0.9375rem] text-fg">{auth.user?.email}</p>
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

function Connection({
  name,
  status,
  envNames,
  altEnv,
}: {
  name: string;
  status: ConnectionStatus;
  envNames: string[];
  altEnv?: string;
}) {
  const chip =
    status.status === "connected" ? (
      <span className="pill border-good-line bg-good-wash text-good">
        <CheckIcon size={12} strokeWidth={2.4} />
        Connected
      </span>
    ) : status.status === "error" ? (
      <span className="pill border-bad-line bg-bad-wash text-bad">{status.problem === "permission" ? "Connected, missing permission" : "Error"}</span>
    ) : (
      <span className="pill text-muted">Not connected</span>
    );
  return (
    <li className="px-4 py-4 sm:px-5" data-testid={`connection-${status.source}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium text-fg">{name}</p>
        {chip}
      </div>
      {status.status === "connected" ? (
        <p className="mt-1 text-[0.8125rem] text-muted">
          {status.detail}
          {status.auth ? ` · ${status.auth}` : ""}
        </p>
      ) : status.status === "error" ? (
        <>
          {status.detail ? (
            <p className="mt-1 text-[0.8125rem] text-muted">
              {status.detail}
              {status.auth ? ` · ${status.auth}` : ""}
            </p>
          ) : null}
          <p className="mt-1 text-[0.8125rem] text-bad">{status.message}</p>
        </>
      ) : null}
      {status.status !== "connected" && status.problem !== "permission" ? (
        <div className="mt-3">
          <p className="text-[0.75rem] text-muted">{status.status === "not_connected" ? "Add in Vercel:" : "Check in Vercel:"}</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {envNames.map((n) => (
              <li key={n}>
                <code
                  className={`rounded-[6px] border px-1.5 py-0.5 font-mono text-[0.75rem] ${
                    status.missing?.includes(n) ? "border-warn-line bg-warn-wash text-warn" : "border-line bg-panel-2 text-fg-2"
                  }`}
                >
                  {n}
                </code>
              </li>
            ))}
          </ul>
          {altEnv ? <p className="mt-2 text-[0.75rem] text-muted">{altEnv}</p> : null}
        </div>
      ) : null}
    </li>
  );
}
