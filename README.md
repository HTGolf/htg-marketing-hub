# HTG Marketing Hub

Private, login-protected marketing workspace for Harry Taylor Golf (Phase 1). Team members log in, capture
marketing ideas as items, and an AI Creative Director turns each idea into a concept, location options and a
shot list. A Brand Guardian checks the result against the brand vision. Any item can be exported as a branded
PDF brief to hand to a videographer.

Stack: Next.js (App Router, TypeScript, Tailwind), Supabase (auth + Postgres), Anthropic Claude API
(server-side only), `@react-pdf/renderer`.

Home opens with live performance numbers from Shopify and Meta Ads: what every $1 of ads returned against the $6
goal, total sales, visitors, conversion rate, abandoned carts, ad spend, CPC, ROAS, a daily sales vs spend chart
and the top performing ad. Each source is optional: without its keys Home shows a dash and a note, never an estimate.
See [Connecting Shopify and Meta](#connecting-shopify-and-meta).

## Local setup

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

Environment variables (never commit real values):

| Name | Where to find it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase dashboard, Project Settings, API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Same page (the anon/public key) |
| `ANTHROPIC_API_KEY` | Anthropic Console. Server-side only, never exposed to the browser |
| `ANTHROPIC_WORKSPACE_ID` | Optional. Only needed if Generate says the key "isn't tied to a workspace": either create the API key inside a workspace in the Claude Console (preferred), or copy the workspace ID from Console, Settings, Workspaces and add it here. When set it is sent as the `anthropic-workspace-id` header on every Claude request |
| `SHOPIFY_STORE_DOMAIN` | Optional. The store's `.myshopify.com` address, e.g. `htgolf.myshopify.com` |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | Optional. From the Shopify Dev Dashboard app, see below |
| `SHOPIFY_ADMIN_TOKEN` | Optional, instead of the client ID and secret: an Admin API token from an older custom app made in the store admin |
| `META_ACCESS_TOKEN` | Optional. A Meta system user token with `ads_read`, see below |
| `META_AD_ACCOUNT_ID` | Optional. The ad account number (with or without `act_`) |
| `METRICS_TIME_ZONE` | Optional. The day boundary for sales and ads numbers. Defaults to `America/Los_Angeles` |
| `APP_TIME_ZONE` | Optional. Decides what "today" is for countdowns like "in 13 days". Defaults to `America/New_York` |

The app builds and the checks run without any of these set. Without `ANTHROPIC_API_KEY`, Generate shows
"AI isn't connected yet" and the Settings page says the AI connection is missing.

## Supabase setup

1. Create a Supabase project.
2. Open the SQL editor and run `supabase/migrations/0001_init.sql` (or `supabase db push` with the CLI). It
   creates the tables, row level security (any signed-in user can read/write everything, anonymous users can do
   nothing) and seeds the brand vision from `docs/advertising-brief.txt`.
3. Authentication, Users: create each team member (Add user, with email and password, tick "Auto confirm").
4. Authentication, Sign In / Providers (or Settings): turn OFF "Allow new users to sign up". The app has no
   sign-up page and access is by invitation only.

## Team logins

Team members set their own passwords through an emailed link. There is no sign-up page.

1. The default Supabase email templates work out of the box. Their links go through Supabase and land on
   `/login`, where the app picks up the session (URL fragment or `?code=`) and sends the user to `/set-password`.
2. Optional: custom templates using `token_hash` need custom SMTP (Supabase will not let you edit templates
   without it). If you set that up, point the links at:
   - "Invite user": `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`
   - "Reset password": `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`
   Both styles keep working side by side.
   In Authentication, URL Configuration, the Site URL must be the deployed Vercel URL in either case, or the
   links will point at the wrong place.
3. Send invites from Authentication, Users, Invite user. The invitee clicks the link, lands on
   `/set-password`, picks a password (minimum 10 characters) and is signed in.
4. Forgotten passwords: "Forgot password?" on the login page sends the Reset password email. The page shows
   the same confirmation whether or not the email exists.

Expired or already-used links redirect to `/login` with a message asking for a new one.

## Assistant

`/assistant` is a chat with an assistant that knows the brand vision, the items and their shoot plans, the
calendar and the live Shopify and Meta numbers. Each person sees only their own chats (newest first, titled from
the first message; delete asks first). Replies stream in; Stop ends one early.

- It looks things up on its own: performance for a date range, items, one item's details, the calendar, the
  brand vision. Numbers come only from those lookups, quoted with their date range.
- It never changes anything without approval. Creating or editing an item, adding or editing a calendar entry,
  and generating an item's plan (which costs money) each show a card with exactly what will change, old value
  to new. Nothing happens until you press Approve. The server runs the change it stored when it was proposed
  (never what the browser sends), validates it again, and accepts each approval once, from the chat's owner
  only. Decline, or sending a new message instead, leaves everything as it was. There are no delete tools.
- Every model call goes through the monthly spend cap and is logged in `ai_usage` as `assistant`. A reply
  uses at most 8 rounds of lookups, and the last 30 or so messages are sent as context.

**Setup:** run `supabase/migrations/0003_assistant.sql` in the Supabase SQL editor (safe to run again). It adds
`assistant_conversations` and `assistant_messages` with row level security that limits each row to its owner.
Until it is run, the Assistant page says it is not set up yet.

## Spend cap

Every AI call first sums this month's `ai_usage.cost_usd` (UTC month) and refuses if it is at or above
`settings.monthly_cap_usd` (default $200; change it on the Settings page). Each call records its tokens
(including prompt-cache reads and writes) and computed cost. Model ids and per-million-token prices live in
`src/lib/ai/models.ts`. Prompts live in `src/lib/ai/prompts/`.

## Connecting Shopify and Meta

Home reads sales from Shopify and ads from Meta on the server. Keys go into Vercel as environment variables and
nowhere else: the app never shows them, and there is no place to type them into the app. After adding or changing
any of them, redeploy. Settings, Connections then shows each source as Connected, Not connected or Error.

Numbers are cached for 10 minutes. Days run on Los Angeles time. "30 days" means the 30 whole days up to
yesterday, compared with the 30 days before that; "Today" is today so far, compared with all of yesterday.

### Shopify

Since January 1, 2026 new custom apps can't be made in the store admin; they are made in the Shopify Dev Dashboard
and give a client ID and secret. The app swaps those for a 24-hour access token by itself.

1. Sign in at [dev.shopify.com/dashboard](https://dev.shopify.com/dashboard/) with the account that owns the store.
2. Go to **Apps**, click **Create app**, choose **Start from Dev Dashboard**, name it `HTG Marketing Hub` and click
   **Create**.
3. On the app's **Versions** page:
   - **App URL**: leave the default (`https://shopify.dev/apps/default-app-home`).
   - **Scopes**: add `read_reports` (sales, sessions and conversion reports) and `read_orders` (abandoned checkouts).
   - Click **Release**.
4. Shopify treats analytics reports as protected customer data. Open the app's **Settings**, then
   **Access requests**, find **Protected customer data** and click **Manage**. Select **Customer data**, give the
   reason "Internal sales dashboard for our own store", click **Apply reasons**, then also select the name, email,
   phone and address fields with the same reason (the reports API asks for this level), complete the data
   protection questions and click **Save**. For an app used only on your own store this does not go to review.
5. Open the app and click **Install app** (in the **Installs** card). Pick the Harry Taylor Golf store and click
   **Install**. The store has to be in the same Shopify organization as the app.
6. In the app's **Settings**, copy the **Client ID** and **Client secret**.
7. In Vercel, open the project, **Settings**, **Environment Variables**, and add for Production (and Preview if
   you use it):
   - `SHOPIFY_STORE_DOMAIN` = `htgolf.myshopify.com`
   - `SHOPIFY_CLIENT_ID` = the client ID
   - `SHOPIFY_CLIENT_SECRET` = the client secret
8. **Deployments**, open the latest one, **⋯**, **Redeploy**.

Already have a custom app made in the store admin before 2026 (Settings, Apps, Develop apps)? It keeps working:
give it the `read_reports` and `read_orders` Admin API scopes and put its Admin API access token in
`SHOPIFY_ADMIN_TOKEN` instead of the client ID and secret.

If you later add a scope, release a new version and approve the change on the store, or the token keeps the old
scopes.

### Meta Ads

The app needs a token that can read the ad account's results (`ads_read`) and the ad account number. A system user
token from your business portfolio is best: it isn't tied to a person and doesn't log out.

1. If you don't have one yet, create a Meta app at [developers.facebook.com](https://developers.facebook.com/)
   (**My Apps**, **Create app**, a Business type app connected to the Harry Taylor Golf business portfolio).
2. Open [business.facebook.com](https://business.facebook.com/), **Settings**, **Users**, **System users**, and
   click **Add**. Name it `Marketing Hub`, role **Employee**.
3. With the system user selected, click **Assign assets**, choose **Ad accounts**, tick the Harry Taylor Golf ad
   account and give **View performance** only. Also assign the app from step 1.
4. Click **Generate new token**, pick the app, choose an expiry (**Never**, or 60 days if your business requires
   expiring tokens; then repeat this step before it runs out), tick **ads_read**, and generate. Copy the token now;
   Meta shows it once.
5. The ad account number is in Ads Manager's account menu and in its address bar (`act=1234567890`).
6. In Vercel add `META_ACCESS_TOKEN` (the token) and `META_AD_ACCOUNT_ID` (the number, `act_` optional), then
   redeploy.

Meta's screens change often; if a label differs, the same options are under the system user's page in Business
settings.

### What each number means

- **Every $1 in Meta ads returned**: Meta-attributed purchase value divided by Meta spend (ROAS), shown in dollars,
  against the $6 goal ($30 in sales for every $5). Purchases use Meta's `omni_purchase`, falling back to `purchase`.
- **Blended**: all Shopify total sales divided by Meta spend. It includes sales ads didn't drive, so it is labelled
  separately and never mixed with ROAS.
- **Visitors** and **Conversion rate**: Shopify sessions, and sessions that completed checkout divided by sessions.
- **Abandoned carts**: checkouts started in the range that were not completed (count, with their value).
- **CPC**: spend divided by link clicks.
- **Top performing ad**: the most Meta-attributed sales in the range, ties broken by ROAS, among ads that spent at
  least $10 or 5% of total spend (so a $2 ad with one sale doesn't win).
- A previous period under 5 shows "was N" instead of a percentage. Spend changes are grey; CPC and abandoned carts
  are better when lower.

## Deploy to Vercel

1. Push this repository to your Git host and import it in Vercel (framework preset: Next.js).
2. Add the environment variables above for Production (and Preview if you use it).
3. Deploy. In Supabase, Authentication, URL Configuration, set the Site URL to your Vercel domain.

The generate route sets `maxDuration = 300`; this needs a Vercel plan that allows long function durations.

## Checks

```bash
npm run build
npx tsc --noEmit
npm run lint
npm test
npm run e2e
```

## End-to-end tests

`npm run e2e` exercises the real app in Chromium with no real credentials. `e2e/mock-supabase.mjs` imitates
the parts of Supabase Auth and PostgREST the app uses (in-memory data, seeded with the brand vision from the
migration and a generated test user) and `e2e/mock-claude.mjs` imitates the Anthropic Messages API.
`e2e/mock-shopify.mjs` and `e2e/mock-meta.mjs` imitate the Shopify Admin API (client credentials token, ShopifyQL
reports, abandoned checkouts) and the Meta Graph API (insights, creative), serving the fixed made-up data in
`e2e/metrics-fixture.mjs`; the tests work out the expected totals from that fixture. The app reaches the mocks only
through env vars it already reads (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`ANTHROPIC_API_KEY`, the SDK's `ANTHROPIC_BASE_URL`, `SHOPIFY_API_BASE_URL`, `META_API_BASE_URL`); there is no test
mode in `src/`. Four app servers run from one build: fully connected, nothing connected, Meta failing, and a refund-heavy Shopify store (`e2e/refunds.test.mjs`: negative sales days stay inside the chart, distinct ticks; before/after shots in `shots/hotfix/`).

`e2e/run.mjs` picks free ports, generates a throwaway email and password, runs `next build` against the mocks,
starts the app, then runs `e2e/app.test.mjs` and `e2e/assistant.test.mjs` (plain `node:test` + the globally installed `playwright`; tracing
is off). It covers login redirect and errors, sign in/out, item creation, generation (all and per section),
shot list edits, status, PDF export, brand edit, settings cap and spend-cap refusal, and the Home performance
numbers (totals, deltas, top ad, ranges, not connected, one source failing, Settings connections). Full-page
screenshots of every screen at 1440x900 and 390x844 (Home performance also at 1024, as `home2-*`) plus `brief.pdf` are written to `E2E_SHOTS_DIR` (default is the session
scratchpad `shots/` folder). The build overwrites `.next`, so run `npm run build` again before deploying locally.

`e2e/assistant.test.mjs` covers the Assistant against the scripted mock model: a performance answer checked
against the fixture, approve creates a calendar entry, decline and skip change nothing, a second approval is
refused, another user cannot read or approve a chat (the mock enforces owner-only rows for the assistant tables
and a second throwaway user is generated), Stop, delete with confirm, and the spend cap. Its screenshots are
`assistant-*.png` (phone shots show the viewport scrolled to the latest message). Set `E2E_FILES` to a
comma-separated list of test files to run only some of them. The runner starts `next` directly and stops every
server it started (also on Ctrl+C), so no `next-server` processes are left behind.
