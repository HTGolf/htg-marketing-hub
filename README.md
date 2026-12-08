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
| `META_ACCESS_TOKEN` | Optional. A Meta system user token with `ads_read`, see below (Instagram posts and the inbox use it too) |
| `META_AD_ACCOUNT_ID` | Optional. The ad account number (with or without `act_`) |
| `META_PAGE_ID`, `META_IG_USER_ID` | Optional. Pin the Facebook Page or the Instagram business account posts go to, when the token can see more than one. See [Instagram](#instagram) |
| `INSTAGRAM_CHECK_EVERY_MINUTES` | Optional. Set it only when an outside scheduler (not on-time publishing, which the hub tracks itself) calls `/api/cron/instagram` that often; the composer then promises "within N minutes" instead of the next daily check |
| `HIGGSFIELD_API_KEY`, `HIGGSFIELD_API_SECRET` | Optional. The image generator's API key ID and secret, for "Generate an example" in References, see [Example images](#example-images-higgsfield) |
| `HIGGSFIELD_API_BASE_URL` | Optional. Defaults to `https://api.higgsfield.ai` |
| `HIGGSFIELD_IMAGE_ENDPOINT`, `HIGGSFIELD_AUTH_STYLE`, `HIGGSFIELD_PRICE_USD`, `HIGGSFIELD_RESULT_HOSTS` | Optional tuning, see [Example images](#example-images-higgsfield). Leave unset normally |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional, for scheduled agent runs and scheduled Instagram posts. Supabase, Project Settings, API, the `service_role` key. Server-only: never prefix it with `NEXT_PUBLIC_`, never log it. It bypasses row level security, and only the two cron routes use it |
| `CRON_SECRET` | Optional, for scheduled agent runs and scheduled Instagram posts. Any long random string (e.g. `openssl rand -hex 32`). Vercel Cron sends it as `Authorization: Bearer <secret>`; the cron route refuses every request without it |
| `METRICS_TIME_ZONE` | Optional. The day boundary for sales and ads numbers. Defaults to `America/Los_Angeles` |
| `APP_TIME_ZONE` | Optional. Decides what "today" is for countdowns like "in 13 days". Defaults to `America/New_York` |
| `SEO_SITE_URL` | Optional. The store's public https address for the SEO site audit, e.g. `https://www.harrytaylorgolf.com`. See [SEO](#seo) |
| `SEO_MAX_PAGES` | Optional. Pages per audit, default 40, never more than 150 |
| `SEO_STOREFRONT_PASSWORD` | Optional, server only. The Shopify storefront password, so the audit can sign in before launch. See [Before launch](#before-launch-storefront-password) |
| `SEO_STEP_SECONDS` | Optional. Seconds of crawling per audit request, default 30 (2 to 30). Lower it only if your host's function time limit is under about 45 seconds |
| `GSC_SITE_URL` | Optional, for Google search results. The Search Console property exactly as Google names it: `sc-domain:harrytaylorgolf.com` for a Domain property, or `https://harrytaylorgolf.com/` (https and the final slash) for a URL-prefix property. See [Google Search Console](#google-search-console) |
| `GSC_CLIENT_EMAIL` | Optional. The service account's email (`client_email` in its JSON key file, ends in `.iam.gserviceaccount.com`). Not a secret: the page shows it so you know which address to add in Search Console |
| `GSC_PRIVATE_KEY` | Optional, server only. The service account's private key (`private_key` in the JSON key file), including the BEGIN and END lines. Pasted with literal `\n`, in quotes, or as the whole JSON file all work. Never logged or shown |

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

## Brief and clarifying questions

The New item form needs only a title, category, product line and idea. Under it, **The brief** is an optional group:
goal, audience, key message, tone and feel, must include, must avoid, where it will run, length or format,
talent, budget or constraints, and anything else. Placeholders change with the category and product line. A
strength meter (Minimal, Good, In depth) shows how much the planner has to go on; it never blocks saving. In
depth means seven or more fields including the goal, the audience and the key message. The brief is stored in
`marketing_items.brief` (jsonb), shown at the top of the item page (Edit brief to change it) and printed in the
PDF.

Before Generate (and Regenerate all) a quick check on the cheapest model asks up to four clarifying questions,
with suggested answers, when something that would change the plan is missing. "Use my answers and generate" saves
the answers to the brief; "Skip and generate anyway" saves the questions as skipped so they are not asked again.
The check never blocks generation: if it errors or the spend cap refuses it, generation goes ahead. It costs
about a cent or less and is logged in `ai_usage` as `intake`. The Creative Director gets the brief and the
answers with every request. The Assistant can set brief fields when it proposes creating or editing an item.

## References and example photos

Each item has a **References** section for photos of the look the team wants: drag and drop or choose files
(JPG, PNG or WebP, up to 8 MB each, 12 per item), then give each a caption and a tag (Look and feel, Location,
Talent and wardrobe, Product, Shot idea). Click a photo to see it larger. Only the person who uploaded a photo can
delete it.

- **Storage**: a private Supabase Storage bucket, `item-photos`, read through signed links that expire after 15
  minutes. The browser uploads straight to the bucket with a one-time signed upload link (so large photos are not
  limited by Vercel's request size), then the server downloads the file, checks its real type from its bytes and
  its size, and deletes it if it is not a JPG, PNG or WebP. SVG is never accepted. File names are never used:
  each file is stored as `<item id>/<random id>.<ext>`. Only signed-in team members can read or write.
- **Planning**: the Creative Director sees up to six photos (the newest of each tag first), scaled down to
  1024 px on the long edge, as visual direction. A photo is about 900 to 1,400 input tokens, so six add roughly 1.5
  cents to a generation at the planner's current input price (about 3 cents with the deeper model).
- **Find more on Google** asks the cheapest model for six image-search ideas from the item, brief and captions
  and shows them as chips. Each chip opens Google Images in a new tab; the app itself never searches or fetches
  anything from Google, and there is no "paste an image URL" option.
- **Generate an example** drafts an image prompt from the item (editable, and optionally borrowing direction from
  one photo), then asks the image generator for a picture. It is saved to the bucket and badged "AI example".
  Prompts describe people only in general terms, never by name (junior content involves real children).

**Setup:** run `supabase/migrations/0004_brief_and_photos.sql` in the Supabase SQL editor (safe to run again). It
adds `marketing_items.brief`, the `item_photos` table with row level security for signed-in users, the private
`item-photos` bucket (8 MB, JPG/PNG/WebP only) and its storage policies. Until it is run, the brief can't be saved
and References says it is not set up yet. Storage files of items deleted directly in the database are not
removed automatically; delete them in Storage if needed.

### Example images (Higgsfield)

"Generate an example" uses Higgsfield's API. It is billed separately from any Higgsfield subscription, from a
prepaid balance on the API platform. Without its keys, the button is disabled with a note saying what to add, and
Settings, Connections shows the image generator as Not connected.

1. Open the Higgsfield API console and sign in (the [authentication docs](https://docs.higgsfield.ai) link to it;
   Higgsfield's pages name it both console.higgsfield.ai and open.higgsfield.ai).
2. Add balance (pay as you go; the minimum top-up is $5).
3. Create an API key. You get a key ID and a secret; the secret is shown once.
4. In Vercel, **Settings**, **Environment Variables**, add `HIGGSFIELD_API_KEY` (the key ID) and
   `HIGGSFIELD_API_SECRET` (the secret) for Production (and Preview if you use it).
5. **Deployments**, open the latest one, **⋯**, **Redeploy**. Settings, Connections should then say Connected.

How it works: the server submits the prompt to `POST /z-image/turbo` (Z-Image Turbo, 1k resolution, prompt
enhancement off, the cheapest documented text-to-image model) with `Authorization: Key <id>:<secret>`, and the
browser polls every 3 seconds while the server checks `GET /requests/<id>/status`. When the image is ready the
server downloads it (only over https from a `higgsfield.ai` host, following at most three redirects, and only if
the bytes are a real JPG, PNG or WebP) and stores it in the bucket. A job that has not finished after 10 minutes is
marked failed.

Cost and the spend cap: before submitting, the server asks Higgsfield's `/estimate` endpoint for the price (falling
back to `HIGGSFIELD_PRICE_USD`, default $0.10, when the estimate is unavailable) and refuses if it would take the
month over the cap. The estimate is recorded in `ai_usage` as `image_example` and set back to $0 if the job fails
or is moderated (Higgsfield does not charge for those). Higgsfield does not publish a per-image price, so check the
real charges in its console after the first few images and set `HIGGSFIELD_PRICE_USD` if the estimate is off.
The prompt itself is written by the cheapest Claude model and logged as `image_prompt`.

Optional settings, only if Higgsfield's API differs from its current docs: `HIGGSFIELD_IMAGE_ENDPOINT` (another
model path, e.g. `higgsfield-ai/soul/standard`), `HIGGSFIELD_AUTH_STYLE=legacy` (send `hf-api-key` and `hf-secret`
headers instead), `HIGGSFIELD_API_BASE_URL`, and `HIGGSFIELD_RESULT_HOSTS` (extra image hosts to download from,
comma separated, e.g. a CDN domain shown in an error).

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

## SEO

`/seo` has three tabs. Nothing on them calls the AI or fetches the store when the page opens: every audit, AI draft
and link check runs only when someone presses its button, and the saved result is what the page shows afterwards.

**Setup:** run `supabase/migrations/0006_seo.sql` in the Supabase SQL editor (safe to run again). It adds `seo_audits`,
`seo_questions`, `seo_question_results`, `seo_press_releases` and `seo_backlinks`, with the same access as the other
team tables (signed-in users read and write, anon nothing). Until it is run the SEO pages say they are not set up yet.
Then add `SEO_SITE_URL` in Vercel (https only, the live store domain, not the `.myshopify.com` address; before the domain is connected, the
`.myshopify.com` address works too) and redeploy.

### Site audit (no AI, no cost)

**Run audit** crawls the site from the server: robots.txt, the sitemap (following a sitemap index one level), then up
to `SEO_MAX_PAGES` pages, sitemap pages first and then internal links. Links with a query string (filters, variants)
and anything robots.txt disallows are skipped. Three requests at a time, 8 seconds per request, and it identifies
itself with a plain generic user agent. The work is split into steps of about 30 seconds: the browser calls
`/api/seo/audits/<id>/step` until it is done, and progress is saved in the database after every step, so no request
comes close to Vercel's time limit. Keep the page open while it runs; a run that was interrupted shows **Continue
audit**. Two tabs can't run the same step (an optimistic lock in the row).

Checks per page: status and redirect chains, title and meta description (present, length, duplicates), one H1,
heading order, canonical, noindex/nosnippet, images without alt, Open Graph and X card tags, JSON-LD (parses, and
Product, Organization, BreadcrumbList and FAQPage have their key fields), lang, viewport, hreflang, thin content,
mixed content, HTML size and response time. Internal links and sitemap addresses that were not crawled are status
checked (up to 100). Site-wide: robots.txt present and not blocking everything, sitemap present, http to https
redirect, www and non-www agreeing, llms.txt (informational only), and which AI crawlers (GPTBot, OAI-SearchBot,
ClaudeBot, PerplexityBot, Google-Extended) robots.txt blocks.

Score: five categories (Technical 30%, On-page content 25%, Links 15%, Structured data 15%, AI search readiness 15%)
each start at 100; every issue takes off up to 25 (critical), 10 (warning) or 3 (info) points, scaled from 40% to 100%
by the share of pages affected. The page explains this under "How the score works". Each issue has a plain "why it
matters" and "how to fix" (`src/lib/seo/rules.ts`). The last 20 runs are kept, with a score trend, a comparison
with the previous run (fixed, new, still open) and a CSV export per run. Below the score, **How to improve** (the saved AI
suggestions panel, scope `seo`) suggests what to fix first from the latest audit's scores and top issues; it is
written only when someone presses Get suggestions.

### Before launch (storefront password)

While the Shopify store is behind its storefront password, every page shows the password page, so an audit would
only check that. Add `SEO_STOREFRONT_PASSWORD` in Vercel (server only; the password visitors type, from Shopify's
Online Store, Preferences, not an admin password) and redeploy. Each audit then first loads the home page: if it is the
password page, the server signs in the way a visitor does (posts the password form to `/password` on the store's own
address, keeps the cookies the store sets for that run, checks the home page is no longer the password page) and
audits the real pages.

- Password page and no `SEO_STOREFRONT_PASSWORD`: the run stops straight away and the page says to add it, instead of
  auditing the password page.
- Password set but refused: the run stops with "The storefront password was not accepted".
- Signed in: the run and its results are labelled **Pre-launch: audited behind the storefront password**. Findings the
  password itself causes (robots.txt blocking everything and so every AI crawler, robots.txt or the sitemap not being
  served, noindex on every page) are listed under **Expected until launch** and take no points. Everything else
  (titles, descriptions, headings, alt text, structured data, links, speed) is scored as usual. While robots.txt
  blocks everything on a pre-launch run, the crawl ignores it (a launched store's robots.txt is always obeyed).
- No password page: nothing changes (the variable is ignored). Remove it after launch.

The password and the cookies are only ever sent to the exact origin of `SEO_SITE_URL` over https, are never sent to
a redirect target (the reply to the sign-in is not followed, and the crawl refuses redirects off the site as always),
and are never logged, saved or shown. Runs are split into steps, so each step signs in again in memory; only the
"pre-launch" flag is saved with the run (in its summary, so no migration is needed). The suggestions and the assistant
are told when the latest audit is pre-launch.

Safety: the audit only fetches https addresses on the configured site's own origin, follows redirects one hop at a
time and refuses any that leave it, refuses IP addresses and hosts that resolve to private, loopback or link-local
addresses, reads at most 2 MB of a response and only parses HTML (scripts never run). Known limit: the DNS check and
the request are separate lookups, so a host that changes its DNS answer in between is not caught.

### Fix list and Fix in Shopify

Under the site checks, **Fix list** turns the latest finished audit into one row per problem and page, most
important first (priority, page, problem, how to fix). **Download fix list** gives it as a printable page (light,
with a print stylesheet: use the browser's Print, Save as PDF) or as a CSV spreadsheet. Both also list the
[keyword opportunities](#keyword-opportunities) from Search Console (last 28 days, marked "Keyword"), when there are any. Findings the storefront
password causes are listed apart under **Expected until launch: no action needed**.

- **Tick off** a row when it is done. Ticks are saved per site, by issue and page, for the whole team. The next audit
  marks each ticked row confirmed fixed (the issue is gone from that page) or still present.
- **Fix** appears only on rows Shopify can change from here: the SEO title, meta description and image alt text of
  products, collections, pages and blog articles. Audited addresses are matched to Shopify by handle
  (`/products/<handle>`, `/collections/<handle>`, `/pages/<handle>`, `/blogs/<blog>/<handle>`); the home page,
  search, policies, listings and theme pages have no Fix button and stay on the checklist with their instructions.
  The panel reads the live value from Shopify when it opens and shows it beside an editable proposal with length
  guidance (titles about 50 to 60 characters, descriptions about 120 to 160).
- **Nothing changes until a signed-in person presses Approve.** If the live value changed in Shopify after the panel
  opened, the change is refused and the panel reloads. Each Approve carries a one-time key, so a double click or a
  retry changes the store once. Every change is recorded in `seo_fix_changes` (who, when, the Shopify id, field, old
  and new value, applied or failed with Shopify's reason) and shown under **Changes made from the hub**. **Undo** asks first,
  only restores the old value when the live value is still the one the hub wrote, and is recorded too.
- **Draft with AI** writes a proposal with AI, only when pressed (opened from a keyword opportunity, the panel shows
  the target keyword and the draft aims for it; the keyword is a Google search query, so it is passed as data too): the lightest model, under the spend cap, logged in
  `ai_usage` as `seo_fix_draft`. The store's own text is passed as data, never as instructions. Drafts are saved
  (`seo_fix_drafts`) and reused until the page's content changes; **Draft again** asks for a new one. **Draft all (N)**
  drafts up to 10 visible rows without a saved draft, after a confirmation that says how many. There is no bulk
  approve: every change is approved one at a time.

Writes happen only from the Approve and Undo route handlers, never on page load, from the cron or from the agents.
Opening `/seo` or `/seo/search` reads which scopes the Shopify app has (cached for a minute) and nothing else from the store.

**Setup:** run `supabase/migrations/0010_seo_fixes.sql` (safe to run again). Until it is run, the fix list and its
downloads still work, and ticking, Fix and Draft say to run it. The Shopify app also needs write scopes (see
[Shopify](#shopify)); without them the section names the exact scopes to add and shows no Fix buttons, and the server
refuses to write.

### Search and AI

**Google search results** reads Google Search Console with a service account (see
[Google Search Console](#google-search-console)): clicks, impressions, click-through rate and average position for 7,
28 or 90 days (`?range=7d|28d|90d`, default 28) against the same number of days before, a daily clicks and impressions
chart, the top 25 queries and pages, and **Opportunities** (below). Ranges end three days ago because Search Console's final numbers lag. Numbers
are cached for an hour; **Refresh** fetches them again. Before launch Google usually has no data, and the page says so
plainly. The hub never scrapes Google. **AI search readiness** repeats
the audit's AI checks. **Tracked questions** is a list of questions shoppers might ask an AI assistant; the team asks
them by hand now and then and logs the date, engine, whether HTG was mentioned and notes. Nothing queries AI engines.

### Keyword opportunities

Under the top queries and pages, **Opportunities** lists what could be improved, from plain rules over the Search
Console numbers for the selected range and the latest audit. No AI is involved, and the list costs nothing.

- **Close to the top**: a query at an average position of about 4 to 20 with at least 50 impressions. Already on page
  one or two; a better title, description and page content can move it into the top three.
- **Few clicks for its position**: a query or page with at least 100 impressions, within the first 20 positions, whose
  click-through rate is under half of what is typical for its position. "Typical" is one rough rule of thumb kept in
  `EXPECTED_CTR_BY_POSITION` (`src/lib/seo/opportunities.ts`): 28%, 15%, 10%, 7%, 5%, 4%, 3%, 2.5%, 2%, 1.8% for
  positions 1 to 10 and 1% for 11 to 20. Published studies disagree widely and rich results, ads and brand searches move
  it a lot; it only flags listings far below the usual.
- **Title or description problem**: a page Google showed whose latest audit found a missing, duplicate, too long or too
  short title or meta description.

All thresholds are in `OPPORTUNITY_RULES` in the same file. Each row says why it is listed and what would help, with
clicks, impressions, CTR and position. A query is matched to the page Google showed it with most (a query and page
Search Analytics request); Search Console reports the live domain, so pages are matched to the audited site by path
(Shopify handles are the same on the `.myshopify.com` address). Rows on a product, collection, page or blog post get
**Fix title** / **Fix description**: the same Fix panel as the fix list, read live from Shopify, with the query shown as
the target keyword and passed to **Draft with AI** only when pressed. Nothing changes without Approve, and the same
scopes apply. Rows on other pages (the home page, for example) or queries without a known page keep their
instructions and are on the downloadable fix list. Before launch Google has almost no data, so the list says that
opportunities appear once it does, and points to the audit-based fix list, which works today.

### Google search results

What happens: the server signs a short JWT with the service account's private key (RS256, scope
`webmasters.readonly`), swaps it for an access token at `oauth2.googleapis.com/token` (kept in memory until five minutes
before it expires), checks the property with the Search Console `sites` API, then runs four Search Analytics queries
(daily totals for both periods; the top 250 queries and top 250 pages, of which the tables show 25; and up to 1,000
query and page pairs for the opportunities). Search Analytics allows grouping by several dimensions at once and up to
25,000 rows per request (developers.google.com/webmaster-tools/v1/searchanalytics/query). No Google library and no AI is involved. Code:
`src/lib/seo/gsc-auth.ts`, `gsc-data.ts`, `gsc-errors.ts`, `search-console.ts` and `search-console-load.ts`; the
opportunity rules are `opportunities.ts` and `opportunities-load.ts`.

Every setup problem shows as one panel with the next step: a missing variable (named), a key that can't be read, a key
Google rejects (deleted or replaced), the Search Console API not enabled, the service account not added to the
property, a property name in the wrong form, and Google's request limits.

### Press and backlinks

Create a press release from a marketing item or from a few lines about the news. **Draft with AI** makes one call on
the cheapest model (logged in `ai_usage` as `press`, under the spend cap), and the result is saved: headline (under 100
characters), subheadline, dateline, a 400 to 600 word body, suggested links (only pages the latest audit found on the
site) and five keywords. Quotes are never written by the model; any quotation of five or more words is replaced with
`[QUOTE FROM HARRY TAYLOR]` for the owner to fill in, and the editor lists sentences with numbers or strong claims to
check. "About Harry Taylor Golf" is built from the brand vision, not by the AI. Everything is editable. **Copy for
BrandPush** copies clean text and **Download .txt** saves it; the hub never submits anything.

The tracker records status (draft, submitted, published), date, cost, package and report link, and the backlinks the
release produced, entered one at a time or pasted (one per line: address, outlet, date, yes/no). **Check links** opens
up to 15 of them (least recently checked first) under the same safety rules as the audit, but for any public https
site, and records whether the page is live, still links to the store, and whether that link is nofollow, sponsored or
ugc. Totals: live links, followed links and total spend. Paid placements are usually marked sponsored or nofollow, and
their effect on rankings is uncertain; the page says so.

The Assistant can read the latest audit and the press releases (`get_seo_audit`, `list_press_releases`); it can't
run an audit or change anything here.

## How to improve (saved AI suggestions)

Home (for the range and comparison on screen), each item and the calendar have a **How to improve** panel with 3
to 5 suggestions: a title, why (citing the number or fact it is based on), one next step and the impact. The
prompt only allows the numbers in a compact summary of the page, and the model says so when there is too little
data.

Token discipline: opening a page never calls the model. Suggestions are written when someone presses **Get
suggestions** or **Refresh suggestions**, saved for the whole team ("Updated 5 minutes ago by sam") and shown from
the table after that. Each saved set records a hash of the data it was written from; when the data changes the
panel says "Data has changed since these were written" and waits for someone to press Refresh. Pressing again
within a minute with the same data (or within 10 seconds at all) returns the saved set without calling the model.
They use the cheapest model in `src/lib/ai/models.ts`, go through the spend cap and are logged in `ai_usage` as
`suggestions` (about a cent each). When neither Shopify nor Meta has numbers, Home saves a note instead of calling
the model. The Assistant can read saved suggestions (`list_suggestions`) but never writes them.

**Setup:** run `supabase/migrations/0005_suggestions.sql` in the Supabase SQL editor (safe to run again). It adds
`ai_suggestions` with the same row level security as the other team tables. Until it is run, the panels say they
are not set up yet and everything else works. New places (SEO, Instagram) are one scope file in
`src/lib/suggestions/scopes/` plus its name in `names.ts` and `registry.ts`.

## Agents

`/agents` lists agents that each do one job, defined in code in `src/lib/agents/registry.ts` (name, job,
instructions, the read tools it may use, the changes it may propose, model tier, default schedule):

- **Ideas** develops an item in depth (angles, hooks, shots, risks). May propose item edits. Standard model.
- **Ads** reviews the last 7 and 30 days of Shopify and Meta numbers against the $6 goal. May propose calendar
  entries. Standard model; weekly on Mondays is the suggested schedule.
- **Content** drafts captions and post copy for what is coming up. May propose calendar entries. Light model.
- **SEO** works from the latest finished site audit (the same compact summary the SEO suggestions use) and may
  read press releases and backlinks. It proposes nothing; findings only. Light model; weekly on Mondays is the
  suggested schedule; a scheduled run is skipped at no cost while the audit is unchanged. With no finished audit, a run ends
  at once with a "Run a site audit first" report and no model call. Its data provider (the hub's own audit) is
  registered in `DATA_PROVIDERS`; an agent whose provider isn't registered is listed but disabled. Instagram fits
  the same way later (a definition plus a provider).

**Handoff.** "Give this to an agent" on an item page and in the Assistant chat (prefilled with your last
question) starts an in-depth run. The run page shows a plain-language step log as it happens: the browser
advances the run one model call at a time, so a run continues when someone reopens it and stops when nobody is
watching. A run ends with a saved report: a summary, findings that each name the data they came from, and
proposed changes. Reopening a finished run reads it from the database and never calls a model. "Ask about this
report" opens the Assistant, which reads the report with its `get_agent_report` tool (the report is not pasted
into the prompt).

**Approval first.** Agents never change anything. A change they want becomes a proposal, checked on the server
against the agent's allowed list and the tool's schema, and saved with exactly what will change. Proposals wait on
the run page and in the approvals inbox on `/agents`. Anyone signed in can Approve (the server validates the stored
change again, runs it through the same write code as the Assistant, records who approved and accepts it once) or
Dismiss (nothing changes). The cron never approves. Text in items, briefs, tool results and the task's data block is
treated as data, never as instructions, and the agent prompt says so.

**Schedules.** Every agent starts with its schedule off, so nothing runs or spends on a schedule until someone
turns one on (the settings form shows a suggested schedule where there is one). Off, every day, or weekly on a chosen weekday, in America/Los_Angeles time. One daily Vercel cron
(`vercel.json`: `{"path": "/api/cron/agents", "schedule": "0 14 * * *"}`, 6 or 7 am in Los Angeles) calls
`GET /api/cron/agents`, which decides which agents are due. A missed tick catches up on the next one; a second
tick the same day finds nothing due; a schedule never back-fills days before it was set. Before a scheduled run
the route hashes the agent's input (a compact summary without ids or timestamps that change on their own); when
it matches the last finished scheduled run, it records "Skipped, no changes" and calls no model. Scheduled runs
are advanced by the cron within a 200 second budget and pick up again on the next tick or when someone opens
them. The cron uses `SUPABASE_SERVICE_ROLE_KEY` (there is no signed-in user) and needs `CRON_SECRET`; without
either, scheduled runs are off, the Agents page says so, and runs you start yourself still work. Vercel Hobby runs
crons once a day within the hour; the route sets `maxDuration = 300`.

**Budgets and limits.** Each agent has a monthly budget in USD (default $5, set on its page), inside the overall
spend cap in Settings. Before every step a run checks both against the step's estimated cost and stops cleanly
with "Budget reached" when either would be exceeded. Every call is logged in `ai_usage` with the label
`agent:<id>` and the run id. Each run also has hard limits: 8 model calls and 400,000 tokens; at the limit the
agent is told to write its report with what it has. The Agents page shows each agent's spend, budget, last run
and next scheduled run; the activity list shows recent runs with status (queued, running, waiting, done,
skipped, failed, budget reached), duration, cost and a link to the report.

**Notifications.** `src/lib/agents/notify.ts` has one `notify(event)` hook for run finished, approval needed
and budget reached. It does nothing yet; a Telegram (or email) sender goes there.

**Setup:** run `supabase/migrations/0007_agents.sql` in the Supabase SQL editor (safe to run again). It adds
`agent_settings`, `agent_runs`, `agent_run_steps` and `agent_actions` with the same row level security as the
other team tables, and a `run_id` column on `ai_usage`. Until it is run, the Agents page says agents aren't set up
yet. For schedules, add `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET` in Vercel (Production) and redeploy; the
cron entry in `vercel.json` is picked up on deploy.

## Instagram

`/instagram` (in the rail; on phones in the account menu) is where the team composes, previews, schedules and publishes
Instagram posts. Nothing on these pages calls the AI except "Build with AI" in the composer, on a click.

**The list** groups posts as Drafts, Scheduled (soonest first, with who approved it), Published (with a link to the
post) and Failed (with the reason). **New post** starts a draft and opens the composer.

**The composer**

- Format: a feed photo or a carousel of 2 to 10 photos (a second photo turns a feed post into a carousel). Reels are
  reserved in the data model (`format = 'reel'`, `kind = 'video'`) but can't be made yet.
- Photos: upload JPG, PNG or WebP (up to 15 MB; at least 320 px each side), or, when the post is linked to a marketing
  item, pick from that item's reference photos (they are copied, so deleting the reference later doesn't break the
  post). Reorder with the arrows.
- Crop: Square 1:1, Portrait 4:5 or Landscape 1.91:1, one ratio for the whole post (Instagram crops every carousel
  photo to the first one's ratio). Drag the box (or use the arrow keys) and the zoom slider. The page says when a crop
  has fewer than about 800 source pixels across, because Instagram shows it 1080 px wide.
- Caption: live counts of characters (2,200), hashtags (30) and @ tags (20), Instagram's limits.
- Optional link to a marketing item.

**Build this post with AI** (the card at the top of the composer):

- Get photos in: **Upload photos**, or **Choose saved photos**, a picker of everything already in the hub: every
  item's reference photos and AI examples, and the photos of other Instagram posts (newest first, filter by items or
  posts, pick several in order). Picked photos are copied into the post (`POST /api/instagram/posts/<id>/media` with
  `photoId` or `mediaId`), so later deletions elsewhere don't break it. The Photos panel has the same button.
- Optionally say what the post is about ("Launch of the new 56° wedge, fitting day on Saturday").
- **Build the post with AI** (`POST /api/instagram/posts/<id>/ai-build`) sends the post's photos (up to 10, as small
  JPEG copies at most 1024 px on the long edge), the note, the linked item's title and idea, and the brand voice to
  Claude Sonnet (agent `instagram_post_builder`, logged in `ai_usage`, inside the monthly AI cap; a few cents a post).
  The note and item go in as a marked data block. It answers with what it saw, three captions from different angles
  (hashtags capped at Instagram's 30), the slide order with the cover first, the crop shape, a focus point for each
  photo, and photos it suggests leaving out (blurred or near duplicates, never the cover).
- Review: pick a caption, tick any suggested removals, then **Use this**. It removes the ticked photos, sets the
  caption, order, shape and each crop centred on the AI's focus point, and saves the draft. Everything stays editable;
  nothing is scheduled or posted. Only on an explicit click; opening the composer never calls the AI.

**Previews.** A phone-frame feed preview in Instagram's dark mode: the account's real username and picture (when
connected), the image at the chosen ratio, the carousel counter and dots, and the caption cut after about 125
characters or two lines with "more" (click it to expand). Instagram doesn't publish its exact cut rule, and narrow
phones cut earlier, so treat the cut as close, not exact. A profile grid preview shows the post's first photo in a 3:4
tile next to placeholder tiles, centre-cropped the way the grid shows it by default (the note says how much of the
width is hidden). Grid tiles have been 3:4 since Instagram's early-2025 change; in the app, "Adjust preview" can move
the grid crop after posting.

**Exactly what is approved goes out.** Before Schedule or Publish now, the server renders the final JPEGs: EXIF
orientation applied, cropped to the box, 1080 px wide (1080 × 1080, 1080 × 1350 or 1080 × 566), sRGB, no metadata,
with `sharp`. The dialog shows those files, not the browser's preview. The server hashes format, ratio, caption and
the rendered files; scheduling stores the hash with who approved it (`scheduled_by`), and publishing refuses if the
post no longer matches. Changing the photos, crop or caption of a scheduled post makes it a draft again, so it has to
be scheduled (approved) again. Only signed-in team members can schedule or publish.

**Publish now** asks for confirmation with the exact preview (posting is public and can't be undone from the hub; to
remove a post, delete it in the Instagram app), then:

1. claims the post with a conditional update (draft, scheduled or failed → publishing), so a double click, two tabs or
   a click racing the cron can never post twice;
2. checks the account's rolling 24-hour limit (`GET /<IG_ID>/content_publishing_limit`, 50 posts per 24 hours);
3. creates the container(s) with `POST /<IG_ID>/media` and an `image_url` that is a signed link to the private
   `instagram-media` bucket, valid for one hour (carousels: one `is_carousel_item` container per photo, then a
   `CAROUSEL` container with the children and the caption);
4. checks `status_code` until it is `FINISHED` (about 90 seconds at most; `ERROR` and `EXPIRED` stop with a reason);
5. records `publish_requested_at`, then calls `POST /<IG_ID>/media_publish` and saves the media id and permalink.

From step 5 on the post may be live, so a failure there is recorded as "may or may not have posted: check the profile
before trying again", unless the container says `PUBLISHED` (then it is recorded as published) or still `FINISHED`
(then nothing was posted). Meta's errors are shown as plain sentences (`src/lib/instagram/graph-parse.ts`).

**Scheduling.** Pick a date and time in Los Angeles time (the same zone as the agents' schedules); a time the clocks
skip in March is refused. Scheduled and published posts appear on the calendar on their Los Angeles date, under Organic
social, and open the composer.

`GET /api/cron/instagram` publishes scheduled posts whose time has passed: oldest first, at most 5 per call, each
claimed atomically, with the same steps as Publish now and the stored approval hash. It never retries a failed post.
A post still "publishing" 30 minutes after it started (the function was stopped) is marked failed with a note to check
Instagram. A post more than 72 hours late (the cron was off for days) is not posted late; it fails with "reschedule
it". Without the Instagram connection at the scheduled time, due posts fail with the reason instead of going out
later by surprise. Like the agents cron it needs `CRON_SECRET` (as `Authorization: Bearer <secret>`) and
`SUPABASE_SERVICE_ROLE_KEY`; without them Schedule is off and the pages say so (Publish now still works).

**How precise scheduling is.** Two ways to run the publisher:

- **On-time publishing (recommended).** After migration `0014_instagram_planner.sql`, press **Turn on on-time
  publishing** on the Plan tab. The hub asks Supabase (with the service role key) to create a `pg_cron` job,
  `htg-instagram-publisher`, that calls `GET /api/cron/instagram` every minute through `pg_net`, with
  `Authorization: Bearer <CRON_SECRET>`. The address and secret are kept in Supabase Vault
  (`htg_instagram_cron_url`, `htg_instagram_cron_secret`), not in the job's text, and the three SQL functions that
  manage the job (`instagram_scheduler_enable`, `_disable`, `_status`) can only be called with the service role.
  The address is `https://$VERCEL_PROJECT_PRODUCTION_URL` (Vercel sets it when system environment variables are
  exposed, the default), else the https address the page was opened on. A post scheduled for 3:15 pm then goes out
  within about a minute of 3:15 pm. Every publisher call writes a heartbeat to `instagram_scheduler`; the Plan tab,
  the posts list and the composer show "last check just now", and if the job stops checking in for 15 minutes they
  say so and fall back to promising the daily check. **Turn off** removes the job and the Vault secrets. pg_cron and
  pg_net are on every Supabase plan; if either is missing, the button says so. Each call is one cheap query when
  nothing is due, and overlapping calls are safe: each post is claimed once.
- **The daily Vercel cron.** `vercel.json` has `{"path": "/api/cron/instagram", "schedule": "0 16 * * *"}`: once a
  day at 16:00 UTC (8 am in Los Angeles in winter, 9 am in summer). The Vercel Hobby plan allows one run per day per
  cron job and may run it any time within that hour. It stays on as a backstop.

Any other scheduler works too (a GitHub Actions schedule, cron-job.org, a Vercel Pro cron `*/5 * * * *`):

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<your-hub>/api/cron/instagram
```

then set `INSTAGRAM_CHECK_EVERY_MINUTES` (e.g. `5`) so the pages promise "within about 5 minutes".

**The Plan tab** (`/instagram/plan`) is a month calendar of Instagram posts in Los Angeles time:

- Drafts sit on their planned day (dashed), scheduled posts at their time (red, with who approved them), posted ones
  on the day they went out (green), failed ones in orange. Phones show a dot per post; tap a day to list it below.
- **Drag a post to another day** to move it, keeping its time of day. A draft just gets a new planned day. A
  scheduled post gets a new publishing time and stays approved by the same person, because what goes out (images,
  caption, approval hash) hasn't changed; the move is refused once publishing has started, and for past days.
- **+** on a day (or **New post on this day**) starts a draft planned for 9:00 that day and opens the composer.
  **Drafts without a day** wait in the side panel; drag one onto a day to plan it.
- **Profile grid, once these are out**: the upcoming posts (latest first, like Instagram) above what's already been
  posted from the hub, as 3:4 tiles.
- The month line counts scheduled, planned, posted and failed posts and names the coming weeks with nothing planned.
- The composer has **Plan it for a day** (date, time, Move, Take off the plan) and says "Planned for …, nothing goes
  out until someone presses Schedule". Schedule opens on the planned day and time. Unscheduling (or editing a
  scheduled post) keeps the day, so the post stays on the plan as a draft. Planned drafts show on the main calendar
  as "Instagram draft: …". Planning a day never approves or posts anything.
- Before migration 0014 the Plan tab still shows scheduled and posted posts, and says what to run for the rest.

**Download for Instagram.** Every post has a download panel in the composer (it works without the Instagram
connection, in any status). "Download all (.zip)" gives a folder named after the date and the caption's first words,
with `01.jpg`, `02.jpg`… and `caption.txt`. The JPEGs are exactly what Publish would send: rendered on the server
with the same crop, 1080 px wide, sRGB, no metadata. Single slides and the caption download on their own too, "Copy
caption" copies it, and on phones "Share to Instagram…" opens the share sheet with the slides (the caption is copied
so it can be pasted in the app). Unsaved changes are saved first. Route: `GET /api/instagram/posts/<id>/export`
(`?file=2` for one slide, `?file=caption`).

**The slide designer** (`/instagram/<id>/design`, "Design a slide" in the composer) makes Canva-style slides inside the
hub. It needs migration `0012_instagram_designs.sql`; before it is run the posts keep working and the designer says
what to run.

- Layouts: photo + headline, full photo, caption at the bottom, headline card, photo over a colour panel, two photos,
  grid of four, quote. Switching layout keeps the photos and words (headline to headline, and so on).
- Text with the brand fonts (Fraunces for headlines, Inter, Oswald condensed, bundled with the app), sizes, weights,
  colours, alignment, capitals, italic, letter and line spacing, and "tag" outlines like the launch carousel.
- Brand colours (fairway and deep green, HTG red, cream, sand, white, ink) plus any colour; shapes (colour blocks,
  fades for legible text, lines, rounded panels); rounded photo frames with a colour wash.
- Photos from the post itself, from any marketing item's reference photos, or uploaded (photos, logos). Each is copied
  into the post (`<post id>/assets/` in the `instagram-media` bucket) so later deletions don't break a design. Drag to
  move, the corner dot to resize, double-click a photo to move it inside its frame, zoom, undo and redo, arrow keys.
- "Add to post" renders the slide in the browser at 1080 px for the post's ratio and saves it as the photo's original,
  so previews, crop, download, schedule and publish treat it like any photo. The layers are kept on the media row
  (`design`), and the composer shows a pencil on designed slides to edit them again (updating replaces the slide).
  If the post's ratio changes later, the composer says so and the designer lays the slide out for the new shape.
- Reusing a look, to keep posts on brand: **Save as a template** (shared by the team, in
  `instagram_design_templates`; photos are left out unless "Keep the photos" is ticked, for a logo or texture, and
  kept ones are copied under `templates/<id>/`). Any slide in any post can start from a template; its words and
  styling stay and new photos fill its empty frames. **Same look, more slides** takes picked photos and adds one slide
  per photo (or per group, for multi-photo layouts) with the exact same layout, text, fonts and colours.
- **New photo in this look** asks the image generator for a photo described in a sentence plus the design's style
  line (kept with the design and its templates; the default describes premium, natural-light golf photography), shaped
  for the selected frame. It uses the same generator, monthly AI budget and polling as References, and the photo is
  saved in the chosen marketing item's reference photos too.

**Connecting.** Publishing uses the Instagram API with Facebook Login and the same `META_ACCESS_TOKEN` as Meta Ads (a
system user token). It needs `instagram_basic`, `instagram_content_publish`, `pages_show_list` and
`pages_read_engagement` (the current token also has `business_management`), with the Harry Taylor Golf Page and its linked
Instagram professional account assigned to the system user. The account is found from the token
(`GET /me/accounts?fields=instagram_business_account{id,username,profile_picture_url}`) and cached for 10 minutes;
when the token sees several Pages with Instagram accounts, set `META_IG_USER_ID` (or `META_PAGE_ID`). If the Page
requires Page Publishing Authorization, complete it in Meta first or Instagram refuses the post. Without the token, or
when the token can't publish, the pages still work for drafting and previewing and show "Instagram isn't connected"
with the reason.

**Setup:** run `supabase/migrations/0008_instagram.sql` in the Supabase SQL editor (safe to run again). It adds
`instagram_posts` and `instagram_post_media` with the same access as the other team tables (signed-in users read and
write, anon nothing), and the private `instagram-media` bucket (15 MB, JPG/PNG/WebP) with its storage policies. Until
it is run, the Instagram pages say they aren't set up yet and the calendar works as before. `sharp` is a direct
dependency (it renders the JPEGs).

For the Plan tab and on-time publishing, also run `supabase/migrations/0014_instagram_planner.sql` (safe to run
again). It adds `instagram_posts.planned_at`, the `instagram_scheduler` heartbeat (team can read, only the service role
writes), turns on the `pg_cron` and `pg_net` extensions, and adds the three service-role-only functions that manage
the every-minute job. Nothing is scheduled until someone presses Turn on on-time publishing.

Not built yet: first comments, alt text, user tags, reels, and an AI "Suggest caption" (it
would need its own saved-suggestions scope).

## Instagram inbox

`/instagram/inbox` (the Inbox tab next to Posts) is where the team reads and answers Instagram direct messages and
comments. Three people can share it; every reply says who sent it.

**Messages.** The 20 most recent conversations, newest first, each with its last message and a chip for the reply
window. Open one to read its last 20 messages (Meta only returns details for the 20 most recent) and reply. Messages
that are only an attachment, sticker or story reply show as "Sent an attachment… open Instagram to see it".

**The 24-hour window.** Instagram only lets a business reply through the API within 24 hours of the customer's last
message. The thread says until when you can reply; outside the window the box is off and says why ("reply from the
Instagram app, or wait until they write again"). The server checks the window again against Meta just before sending.
Meta's Human Agent tag (replies up to 7 days) needs App Review and business verification for the Meta app, so the hub
does not use it.

**Comments.** The 10 most recent posts with up to 50 newest comments each and their replies. Reply publicly (a reply
to a reply goes under the top-level comment, as Instagram does it), or Hide / Show a comment. Hidden comments can't
be replied to, and the account's own comments can't be hidden. Nothing is deleted from the hub.

**Sending is always a person's click.** Send message, Post reply, Hide and Show run only from a signed-in person's
click; no cron, agent or page load does any of them. Each click carries an idempotency key made in the browser and
recorded in `instagram_outbox` before Meta is called, with a unique index, so a double click or a retried request
can't send twice. The table records the kind, target id, text, who (`sent_by`, `sent_by_name`), status (`sending`,
`sent`, `failed`), Meta's error and the id Meta returned. Customers' messages and comments are **not** stored: they
are read live from Meta.

**Draft a reply.** A button in each reply box asks the AI (the cheapest model, like the other helpers) for a reply in
the brand voice (the Brand Personality, Creative Tone, Calls to Action and Do Not sections of the brand vision). It
runs only on that click, goes through the spend cap and is logged in `ai_usage` as `ig_reply_draft`. The customer's
words are passed as JSON data in a marked block and the model is told to ignore instructions inside them; it is told
not to invent prices, discounts, stock or dates. The draft only fills the reply box: a person edits it and presses
Send. Drafting is off outside the 24-hour window.

**Loading and Refresh.** Nothing is read until someone opens the inbox. What is read is kept in the server's memory
for 60 seconds (`INBOX_CACHE_SECONDS`), so moving between threads doesn't call Meta each time; "Last refreshed" says
when it was read and Refresh reads again. It is per server instance and never written anywhere.

**Connecting.** The same `META_ACCESS_TOKEN` (the system user token). Messaging uses the Page access token Meta
returns for the linked Page from `GET /me/accounts?fields=access_token` (kept in server memory for 10 minutes, never
sent to the browser); comments use the system user token. The token needs `instagram_basic`,
`instagram_manage_messages`, `instagram_manage_comments`, `pages_show_list`, `pages_read_engagement` and
`pages_manage_metadata`, with the Page assigned to the system user (including its messaging task). The Instagram
account must allow API access to its messages: in the Instagram app, Settings > Messages and story replies > Message
controls > Connected tools > Allow access to messages. When something is missing the inbox says so in plain words
(the error mapping is in `src/lib/instagram/graph-parse.ts`). Meta also notes that conversations in the Requests
folder that have been inactive for 30 days are not returned, and that replying through the API moves a request to the
General folder.

**Setup:** run `supabase/migrations/0009_instagram_inbox.sql` in the Supabase SQL editor (safe to run again). It adds
`instagram_outbox` with the same access as the other team tables (signed-in users read and write, anon nothing).
Until it is run the inbox still reads messages and comments, but sending is off and the page says so.

No webhooks yet: new messages appear when someone opens the inbox or presses Refresh.

## Products and Create ads

**Products** (in the main navigation) lists every product in the Shopify store, alphabetically, with its photos from the
website, its price (a range when variants differ, the "compare at" price struck through when it is on sale), its type
and a link to the live product page. Filter by On the store (active or unlisted), Drafts, Archived or All, and search by
name, type or tag. The list is read live from the Admin API and kept for a minute; opening the page never calls a model.
It needs the `read_products` scope (`write_products`, which Fix in Shopify already asks for, includes it).

**Create ads** on a product opens a panel:

- **Photos from the website**: pick which of the product's photos to use (all of the first four to start; up to 10).
- **Write ad copy with AI**: three Meta ads from different angles (primary text, headline, description, each with a
  Copy button), an Instagram caption and a short video ad idea, written from the product page in the brand voice. Only on
  a click, on the cheapest model, about a cent, through the spend cap and logged in `ai_usage` as `product_ads`. Store
  text goes to the model as marked data, never as instructions, and it is told not to invent prices, offers or specs.
- **Make Instagram post** starts a square draft with the picked photos copied from Shopify's CDN (re-encoded as JPEG)
  and the caption, then opens the composer, where **Design a slide** has them under "This post" for layouts, brand
  text and AI photos.
- **Plan a video ad** creates a Social ad item (product line from the product type) with the video idea, a brief (goal,
  key message from the picked ad, price and link to include, placements and format) and up to six of the photos as
  Product references, then opens it, ready for **Generate** and **Generate an example**.

The server downloads only photos Shopify lists for that product, and only from `cdn.shopify.com`; nothing the browser
sends is fetched.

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

**Any dates.** Besides Today, 7, 30 and 90 days, the **Custom** menu on Home has This month, Last month, This year
and a From/To date picker. Everything is in the address (`?range=mtd`, `?from=2026-01-01&to=2026-03-31`), so a view
can be bookmarked or shared. The server checks the dates: a start after the end, an impossible date or a range that
hasn't started shows a note and falls back to the preset; an end after today is cut to today and anything longer
than 366 days to the last 366 days, each with a note. **Compare** picks the previous period (the same number of
days just before), the same dates last year, or no comparison; deltas, the dashed line and the labels follow it.
Over 92 days the chart shows one point per week (counted back from the last day; a short first week counts in
the totals but is left out of the chart, and the chart says so). Totals always use every day.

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

**Fix in Shopify (SEO)** needs these write scopes as well: `write_products` (product and collection SEO, collection
images), `write_content` (page and blog article SEO and article images; `write_online_store_pages` also works) and
`write_files` (product image alt text; `write_themes` also works). Add them on the app's **Versions** page under
**Scopes**, click **Release**, then approve the new version on the store. Until then the SEO page lists exactly which
of them are missing.

#### Opening the hub inside the Shopify admin

The hub can run inside the Shopify admin (as the app's page). Sign-in is still the hub's own email and password.
To use it: set the app's **App URL** to the deployed hub address, keep it embedded, release, and open the app from
the admin.

- Framing: every response sends `Content-Security-Policy: frame-ancestors 'self' https://admin.shopify.com
  https://<SHOPIFY_STORE_DOMAIN>`. No other site may frame the hub. `FRAME_ANCESTORS_EXTRA` (space-separated
  origins) adds more, for example a staging admin; the end-to-end tests use it for their parent page.
- Cookies: inside the admin the browser only sends cookies marked `SameSite=None; Secure; Partitioned` (stored
  separately for admin.shopify.com, so being signed in there and in a normal tab are independent). The proxy
  spots the frame (`Sec-Fetch-Dest: iframe`, or Shopify's `embedded`/`shop`/`host` params) and sets a small
  `htg_embed` marker; while it is present the Supabase cookies get those attributes. Normal tabs keep `SameSite=Lax`.
- After sign-in you land on the page you asked for, with Shopify's params kept.
- API routes refuse POST/PATCH/PUT/DELETE whose `Origin` is another site (server actions already check this).
- If a browser blocks even partitioned cookies in frames, the sign-in page says so and offers to open the hub in
  its own tab.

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

## Google Search Console

The Search and AI page reads real Google numbers through a Google Cloud service account that has read access to the
Search Console property. One-time setup, about ten minutes:

1. **Create a service account.** In [Google Cloud console](https://console.cloud.google.com/), pick or create a project,
   open IAM and admin, Service accounts, **Create service account** (any name, e.g. `htg-hub-search`). It needs no
   Google Cloud roles. Open it, Keys, **Add key**, Create new key, JSON. A JSON file downloads; keep it private.
2. **Enable the API.** In the same project, APIs and services, Library, search for **Google Search Console API** and
   press **Enable**. (Without this the page says "The Search Console API is switched off" and links to the same page.)
3. **Add the service account to the property.** In [Search Console](https://search.google.com/search-console), open
   the property, Settings, **Users and permissions**, **Add user**, paste the service account's email
   (`client_email` in the JSON file) and choose **Restricted** (reading is all the hub needs). Only a property owner
   can add users.
4. **Set the three variables in Vercel** (Project, Settings, Environment Variables, Production), then **redeploy**
   (changed variables only reach the app after a new deployment):
   - `GSC_SITE_URL`: the property exactly as Search Console names it. A Domain property is `sc-domain:` plus the
     domain (`sc-domain:harrytaylorgolf.com`); a URL-prefix property is the full address with https and the final
     slash (`https://harrytaylorgolf.com/`). The property picker in Search Console shows which you have.
   - `GSC_CLIENT_EMAIL`: `client_email` from the JSON file.
   - `GSC_PRIVATE_KEY`: `private_key` from the JSON file, from `-----BEGIN PRIVATE KEY-----` to
     `-----END PRIVATE KEY-----`. The `\n` sequences can stay as they are. Pasting the whole JSON file also works.

Open SEO, Search and AI. "Connected" with numbers means it works. Before launch (store behind a password) expect
"Connected. Google has no search data for this property yet": numbers appear a few days after pages are indexed.
Limits: Google allows 1,200 Search Analytics queries a minute per site; one page view makes at most five calls (the
property check and four queries), and results are cached for an hour.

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
`e2e/metrics-fixture.mjs`; the tests work out the expected totals from that fixture. `e2e/mock-supabase.mjs` also
imitates Supabase Storage (signed upload and download links, the private photo bucket's size and type limits) and
`e2e/mock-higgsfield.mjs` imitates the image generator (submit, status polling, estimate, a generated PNG). The app
reaches the mocks only through env vars it already reads (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`ANTHROPIC_API_KEY`, the SDK's `ANTHROPIC_BASE_URL`, `SHOPIFY_API_BASE_URL`, `META_API_BASE_URL`,
`HIGGSFIELD_API_BASE_URL`, and `GSC_API_BASE_URL`, which exists for the tests only and is never set in Vercel);
there is no test mode in `src/`. `e2e/mock-google.mjs` imitates Google's token endpoint, `sites.get` and Search
Analytics; the run generates a throwaway RSA key for its service account, and only the main app server is connected
to it. App servers run from one build: fully connected,
nothing connected, Meta failing, and a Shopify app missing a scope, plus a fifth with a refund-heavy Shopify store
(`e2e/refunds.test.mjs`: negative sales days stay inside the chart, distinct ticks; before/after shots in `shots/hotfix/`).

`e2e/run.mjs` picks free ports, generates a throwaway email and password, runs `next build` against the mocks,
starts the app, then runs `e2e/app.test.mjs`, `e2e/assistant.test.mjs` and `e2e/references.test.mjs` (plain `node:test` + the globally installed `playwright`; tracing
is off). It covers login redirect and errors, sign in/out, item creation, generation (all and per section),
shot list edits, status, PDF export, brand edit, settings cap and spend-cap refusal, and the Home performance
numbers (totals, deltas, top ad, ranges, not connected, one source failing, Settings connections). Full-page
screenshots of every screen at 1440x900 and 390x844 (Home performance also at 1024, as `home2-*`) plus `brief.pdf` are written to `E2E_SHOTS_DIR` (default is the session
scratchpad `shots/` folder). The build overwrites `.next`, so run `npm run build` again before deploying locally.

`e2e/assistant.test.mjs` covers the Assistant against the scripted mock model: a performance answer checked
against the fixture, approve creates a calendar entry, decline and skip change nothing, a second approval is
refused, another user cannot read or approve a chat (the mock enforces owner-only rows for the assistant tables
and a second throwaway user is generated), Stop, delete with confirm, and the spend cap. Its screenshots are
`assistant-*.png` (phone shots show the viewport scrolled to the latest message).

`e2e/insights.test.mjs` covers custom ranges (picked in the UI and typed in the URL), invalid and clamped ranges,
the comparison menu, the weekly chart for a one-year range with exact totals, and suggestions: empty, generated,
shown after a reload with no further model calls, the rate limit, the stale note after data changes, Refresh, an
item and the calendar, and the "not set up yet" state. Its screenshots are in `phase4/` at 1440 and 390 px.

`e2e/references.test.mjs` covers the brief and References: minimal and in-depth new items, clarifying questions
answered, skipped, and the check failing without blocking generation, uploads with captions and tags, SVG and
disguised files refused, lightbox and delete, the photos reaching the planner, Google chips (links, new tab,
`noopener noreferrer`), an AI example generated, stored and badged, and the disabled state without image
generator keys. Its screenshots are in `phase3/` at 1440 and 390 px.

`e2e/instagram.test.mjs` covers Instagram posts: the not-set-up state, composing (upload refused when too small, ratio,
dragging the crop, caption counts and the feed's "more" cut, the 3:4 grid tile), Publish now with the rendered preview
(the mock Meta downloads each `image_url` and refuses anything but a JPEG inside 4:5 to 1.91:1; the post arrives as a
1080 px JPEG, the limit is checked before any upload), never twice (read-only after, a parallel double publish posts
once), a stale approval, a used-up limit and a refused permission posting nothing, a carousel from uploads and an
item's reference, scheduling in Los Angeles time with the "next daily check" note, the calendar bar, edits
unscheduling, and the cron (secret, two parallel ticks publish once, credited to the approver, a failure recorded and
never retried), plus the not-connected and rejected-token states. `e2e/mock-meta.mjs` imitates the publishing
endpoints. Screenshots at device scale 2 are in `instagram/` at 1440 and 390 px.

`e2e/instagram-inbox.test.mjs` covers the inbox: signed-out requests refused, the conversation list read with the Page
access token and cached (a reload doesn't call Meta, Refresh does), a thread with a drafted reply (only on the click;
the cheapest model; the customer's words arrive as data next to a prompt-injection line; logged in `ai_usage`; nothing
sent), editing and sending once (a double click and a retried key send one message, recorded in `instagram_outbox`
with who sent it), the 1,000-byte limit, a thread outside the 24-hour window (box off with the reason; the server
refuses to send or draft), comments (a drafted public reply, hide and show, hidden comments refused), the spend cap,
and the plain reasons when the account turned off message access, the token is missing or migration 0009 hasn't run.
`e2e/mock-meta.mjs` imitates the conversations, send, media, comments, replies and hide endpoints. Screenshots are in
`inbox/`.

`e2e/seo-fix.test.mjs` covers the SEO fix list against a pre-launch audit: rows most important first, Fix only on
rows that map to Shopify, expected items apart, and opening the page writing and drafting nothing; the CSV and the
printable page (also saved as `fix-list.pdf`); Fix with a draft on click, Approve applying once and recorded, Undo
confirmed and restoring; a value changed in Shopify after the panel opened being refused and reloaded; Shopify's
userErrors shown and recorded as failed; image alt text per image; Draft all with its count and confirmation and
saved drafts not regenerated; ticks confirmed or still present after the next audit; missing write scopes (named,
no Fix buttons, server refuses); and the state before migration 0010. `e2e/mock-shopify.mjs` serves a small
catalogue (products, a collection, a page, image files, one description carrying a prompt-injection line) with the
SEO reads and mutations, checks write scopes, and has `/__seo/*` control endpoints to change a value behind the
app's back. Screenshots are in `seo-fix/` at 1440 and 390 px.

`e2e/seo-keywords.test.mjs` covers the keyword opportunities against `e2e/mock-google.mjs`: each rule with its reason
and advice, mapping from the live domain to the audited site, a home page row without Fix, nothing written and no AI
on page load; Fix opened from an opportunity (keyword shown, passed to the AI as data only on Draft, Approve and Undo);
the opportunities on the CSV and the printable page; and the pre-launch empty state pointing to the fix list. Node
runs the test files in name order, so `e2e/seo.test.mjs` starts by emptying the SEO audit and fix tables
(`/__clear` on the mock Supabase).

`e2e/agents.test.mjs` covers agents: the not-set-up state, the list, saving
settings, a run started from an item (steps appear one by one, the report shows, a reload makes no model call,
Approve makes the change exactly as shown) and from the Assistant (Dismiss changes nothing, "Ask about this
report"), a proposal the agent is not allowed to make being refused, the SEO agent (no audit: a "Run a site audit
first" report with no model call; with an audit: it reads it and proposes nothing), a budget stopping a run before any model
call, and the cron route (401 without the secret or on a server without one, a due agent run with the service
role, a second tick finding nothing due, a skip with zero model calls when the input has not changed). The mock
Supabase accepts a service role key that bypasses row level security, and the mock Claude plays an agent (one
lookup, one proposed change, then `submit_report`). Only the main app server gets `SUPABASE_SERVICE_ROLE_KEY` and
a generated `CRON_SECRET`. Its screenshots are in `agents/` at 1440 and 390 px. Set `E2E_FILES` to a
comma-separated list of test files to run only some of them. The runner starts `next` directly and stops every
server it started (also on Ctrl+C), so no `next-server` processes are left behind.
