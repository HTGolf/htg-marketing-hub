# HTG Marketing Hub

Private, login-protected marketing workspace for Harry Taylor Golf (Phase 1). Team members log in, capture
marketing ideas as items, and an AI Creative Director turns each idea into a concept, location options and a
shot list. A Brand Guardian checks the result against the brand vision. Any item can be exported as a branded
PDF brief to hand to a videographer.

Stack: Next.js (App Router, TypeScript, Tailwind), Supabase (auth + Postgres), Anthropic Claude API
(server-side only), `@react-pdf/renderer`.

Phase 2 (sales and ads numbers) is not built yet; the Home page shows labelled Performance tiles that say which
connection each number needs. No figures are shown until real data is connected.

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

## Spend cap

Every AI call first sums this month's `ai_usage.cost_usd` (UTC month) and refuses if it is at or above
`settings.monthly_cap_usd` (default $200; change it on the Settings page). Each call records its tokens
(including prompt-cache reads and writes) and computed cost. Model ids and per-million-token prices live in
`src/lib/ai/models.ts`. Prompts live in `src/lib/ai/prompts/`.

## Deploy to Vercel

1. Push this repository to your Git host and import it in Vercel (framework preset: Next.js).
2. Add the three environment variables above for Production (and Preview if you use it).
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
migration and a generated test user) and `e2e/mock-claude.mjs` imitates the Anthropic Messages API. The app
reaches them only through env vars it already reads (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`ANTHROPIC_API_KEY`, and the SDK's `ANTHROPIC_BASE_URL`); there is no test mode in `src/`.

`e2e/run.mjs` picks free ports, generates a throwaway email and password, runs `next build` against the mocks,
starts the app, then runs `e2e/app.test.mjs` (plain `node:test` + the globally installed `playwright`; tracing
is off). It covers login redirect and errors, sign in/out, item creation, generation (all and per section),
shot list edits, status, PDF export, brand edit, settings cap and spend-cap refusal. Full-page screenshots of
every screen at 1440x900 and 390x844 plus `brief.pdf` are written to `E2E_SHOTS_DIR` (default is the session
scratchpad `shots/` folder). The build overwrites `.next`, so run `npm run build` again before deploying locally.
