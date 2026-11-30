-- HTG Marketing Hub: initial schema.
-- Invite-only app: any authenticated user can read/write everything; anon can do nothing.

create extension if not exists "pgcrypto";

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------- marketing_items
create table public.marketing_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null check (category in (
    'Commercial', 'TV ad', 'Social ad', 'Search ad', 'Email', 'Organic video', 'Photo shoot'
  )),
  product_line text not null check (product_line in (
    'Wedges', 'Junior Sets', 'Gloves and Accessories', 'HT University', 'Brand'
  )),
  idea text not null default '',
  status text not null default 'Idea' check (status in (
    'Idea', 'Planned', 'Shooting', 'Editing', 'Live'
  )),
  shoot_date date,
  shoot_location text,
  deliverables text,
  concept jsonb,
  locations jsonb,
  shot_list jsonb,
  brand_check jsonb,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index marketing_items_status_idx on public.marketing_items (status);
create index marketing_items_shoot_date_idx on public.marketing_items (shoot_date);

create trigger marketing_items_updated_at
before update on public.marketing_items
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- brand_vision (single row)
create table public.brand_vision (
  id boolean primary key default true check (id),
  content text not null,
  updated_at timestamptz not null default now()
);

create trigger brand_vision_updated_at
before update on public.brand_vision
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- ai_usage
create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.marketing_items (id) on delete set null,
  agent text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  created_at timestamptz not null default now()
);

create index ai_usage_created_at_idx on public.ai_usage (created_at);

-- ---------------------------------------------------------------- settings (single row)
create table public.settings (
  id boolean primary key default true check (id),
  monthly_cap_usd numeric(12, 2) not null default 200
);

insert into public.settings (id, monthly_cap_usd) values (true, 200);

-- ---------------------------------------------------------------- RLS
alter table public.marketing_items enable row level security;
alter table public.brand_vision enable row level security;
alter table public.ai_usage enable row level security;
alter table public.settings enable row level security;

create policy "team full access" on public.marketing_items
  for all to authenticated using (true) with check (true);
create policy "team full access" on public.brand_vision
  for all to authenticated using (true) with check (true);
create policy "team full access" on public.ai_usage
  for all to authenticated using (true) with check (true);
create policy "team full access" on public.settings
  for all to authenticated using (true) with check (true);
-- No policies for anon: with RLS enabled, anon can do nothing.

revoke all on public.marketing_items, public.brand_vision, public.ai_usage, public.settings from anon;
grant select, insert, update, delete on public.marketing_items, public.brand_vision,
  public.ai_usage, public.settings to authenticated;

-- ---------------------------------------------------------------- seed brand vision
insert into public.brand_vision (id, content) values (true, $brief$# Harry Taylor Golf: Advertising Creative Brief

## Brand Mission
Make premium golf equipment easier to buy while establishing Harry Taylor as the most credible and experienced designer in golf.

## Primary Brand Promise
Nobody has the experience Harry does. Premium. Authentic. Versatile.

## Business Goal
Support a 5:1 revenue ROAS and drive growth of wedges, junior sets, accessories, HT University and future app engagement.

## Target Audiences
1. Serious golfers seeking premium wedges.
2. Parents, grandparents, coaches, and supporters of junior golfers.
3. Existing golfers seeking quality accessories and gifts.

## Brand Personality
Expert, authentic, premium, educational, approachable, trustworthy, founder-led.

## What Makes HTG Different
Harry Taylor is a PGA member, former Tour player, designer at TaylorMade and Mizuno, and mentor to industry-leading club designers. The founder story is the core differentiator.

## Mandatory Messaging Pillars
- Harry's unmatched experience
- Premium performance
- Versatility and scoring improvement
- Correct fitting matters
- Long-term golfer development
- Education before promotion

## Creative Tone
Tell stories. Show results. Avoid hard-sell advertising. Content should feel educational, credible, and human.

## Adult Wedge Creative
Tell stories that emphasize the quality and versatility of the wedges. Tie everything to Harry's experience. Show full swings, chips, bunker shots, turf interaction, gap management, versatility and complete set benefits. Hero offer: 3 wedges for $497 or 1 wedge for $179.

## Junior Creative
Feature boys and girls. Show development path from beginner to competitor. Use age for navigation but reinforce fitting by height, strength and skill. Stress these sets are for competitive and future competitive junior golfers. Parents and grandparents who want the best for their kids.

## Accessories Creative
Focus on quality, value, and smart purchasing. Demonstrate AAA Cabretta leather and convenience of multi-pack purchasing.

## Visual Guidelines
Premium photography, clean design, close-up product details, authentic golfers, real practice and play environments, appearances by Harry.

## Calls to Action
- Get the best
- Find Your Fit
- Take the Fitting Quiz
- Learn from Harry
- Join HT University

## Do Not
- Compete on discounts
- Imitate other brands
- Position products as cheap
- Use age alone for junior fitting
- Create generic golf advertising

## Creative Execution Matrix

| Category | Key Message | Proof | Desired Action |
|---|---|---|---|
| Wedges | Premium, versatile scoring tools | Harry story, performance demos | Buy 3-wedge set |
| Junior Sets | Premium pathway for serious juniors | Sizing system, development levels | Take fitting quiz |
| Gloves | Quality + value | AAA Cabretta leather | Add to cart |
| HT University | Learning community | Exclusive education | Join now |
$brief$);
