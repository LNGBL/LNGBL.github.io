begin;

-- LangBlue's economic engine is isolated from the existing subscription catalogue.
-- Market selection is explicit; the platform must not infer a market from sensitive traits.
create table if not exists public.economy_market_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  market_id text not null check (market_id in ('A','B')),
  selected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.economy_market_memberships enable row level security;
revoke all on public.economy_market_memberships from anon;
grant select, insert, update on public.economy_market_memberships to authenticated;
drop policy if exists economy_market_membership_read_own on public.economy_market_memberships;
create policy economy_market_membership_read_own on public.economy_market_memberships
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists economy_market_membership_insert_own on public.economy_market_memberships;
create policy economy_market_membership_insert_own on public.economy_market_memberships
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists economy_market_membership_update_own on public.economy_market_memberships;
create policy economy_market_membership_update_own on public.economy_market_memberships
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.economy_lock_market_after_purchase()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if exists (
      select 1 from public.subscription_requests sr
      where coalesce(sr.requester_user_id, sr.learner_user_id) = new.user_id
        and sr.payment_confirmed_at is not null
    ) then
      raise exception 'MARKET_MUST_BE_SET_BEFORE_FIRST_PURCHASE';
    end if;
  elsif new.market_id is distinct from old.market_id and exists (
    select 1 from public.subscription_requests sr
    where coalesce(sr.requester_user_id, sr.learner_user_id) = old.user_id
      and sr.payment_confirmed_at is not null
  ) then
    raise exception 'MARKET_LOCKED_AFTER_FIRST_SUCCESSFUL_PURCHASE';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.economy_lock_market_after_purchase() from public, anon, authenticated;
drop trigger if exists economy_market_lock_after_purchase on public.economy_market_memberships;
create trigger economy_market_lock_after_purchase
before insert or update on public.economy_market_memberships
for each row execute function public.economy_lock_market_after_purchase();

create table if not exists public.economy_pricing_rules (
  market_id text primary key check (market_id in ('A','B')),
  enabled boolean not null default false,
  popularity_buyer_threshold integer not null default 16 check (popularity_buyer_threshold >= 1),
  low_sales_buyer_threshold integer not null default 3 check (low_sales_buyer_threshold >= 0),
  increase_step_pct numeric(5,2) not null default 5 check (increase_step_pct > 0 and increase_step_pct <= 50),
  low_sales_drop_pct numeric(5,2) not null default 8 check (low_sales_drop_pct >= 0 and low_sales_drop_pct <= 8),
  max_lifetime_increase_pct numeric(5,2),
  updated_at timestamptz not null default now(),
  check (max_lifetime_increase_pct is null or max_lifetime_increase_pct >= 0)
);
insert into public.economy_pricing_rules(market_id) values ('A'),('B')
on conflict (market_id) do nothing;
alter table public.economy_pricing_rules enable row level security;
revoke all on public.economy_pricing_rules from anon, authenticated;

create table if not exists public.economy_product_prices (
  market_id text not null check (market_id in ('A','B')),
  product_id text not null references public.products(id) on delete restrict,
  base_price_irt bigint not null check (base_price_irt >= 0),
  current_price_irt bigint not null check (current_price_irt >= 0),
  unit_cost_irt bigint check (unit_cost_irt is null or unit_cost_irt >= 0),
  updated_at timestamptz not null default now(),
  primary key (market_id, product_id)
);
alter table public.economy_product_prices enable row level security;
revoke all on public.economy_product_prices from anon, authenticated;

create table if not exists public.economy_price_events (
  id uuid primary key default gen_random_uuid(),
  market_id text not null check (market_id in ('A','B')),
  product_id text not null references public.products(id) on delete restrict,
  period_start timestamptz not null,
  period_end timestamptz not null,
  successful_buyer_count integer not null check (successful_buyer_count >= 0),
  old_price_irt bigint not null,
  new_price_irt bigint not null,
  change_pct numeric(7,3) not null,
  reason text not null check (reason in ('popularity_increase','low_sales_adjustment','no_change','manual')),
  created_at timestamptz not null default now(),
  check (period_end > period_start)
);
create index if not exists economy_price_events_product_idx
  on public.economy_price_events(market_id, product_id, created_at desc);
alter table public.economy_price_events enable row level security;
revoke all on public.economy_price_events from anon, authenticated;

create table if not exists public.economy_plan_x_rules (
  product_id text primary key references public.products(id) on delete restrict,
  enabled boolean not null default false,
  thresholds_irt bigint[] not null default array[1500000,2500000]::bigint[],
  reset_payable_price_irt bigint not null default 750000 check (reset_payable_price_irt >= 0),
  unit_cost_irt bigint,
  minimum_margin_irt bigint,
  auto_review boolean not null default false,
  auto_exit boolean not null default false,
  updated_at timestamptz not null default now(),
  check (cardinality(thresholds_irt) between 1 and 2),
  check (array_position(thresholds_irt, null) is null),
  check (unit_cost_irt is null or unit_cost_irt >= 0),
  check (minimum_margin_irt is null or minimum_margin_irt >= 0)
);
alter table public.economy_plan_x_rules enable row level security;
revoke all on public.economy_plan_x_rules from anon, authenticated;

create table if not exists public.economy_plan_x_events (
  id uuid primary key default gen_random_uuid(),
  product_id text not null references public.products(id) on delete restrict,
  market_id text not null default 'B' check (market_id = 'B'),
  cycle_number smallint not null check (cycle_number between 1 and 2),
  threshold_irt bigint not null,
  market_price_irt bigint not null,
  payable_price_irt bigint not null,
  support_amount_irt bigint not null check (support_amount_irt >= 0),
  outcome text not null check (outcome in ('eligible','blocked_cost_floor','review_required','exited')),
  created_at timestamptz not null default now(),
  unique(product_id, cycle_number)
);
alter table public.economy_plan_x_events enable row level security;
revoke all on public.economy_plan_x_events from anon, authenticated;

create table if not exists public.ln_token_policy (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  reward_ln_per_successful_purchase numeric(18,6),
  toman_per_ln numeric(18,2),
  updated_at timestamptz not null default now(),
  check (reward_ln_per_successful_purchase is null or reward_ln_per_successful_purchase >= 0),
  check (toman_per_ln is null or toman_per_ln > 0)
);
insert into public.ln_token_policy(singleton) values (true) on conflict (singleton) do nothing;
comment on table public.ln_token_policy is
  'LN is an internal, non-transferable loyalty credit by default; not a cryptocurrency, investment, or redeemable cash balance.';
alter table public.ln_token_policy enable row level security;
revoke all on public.ln_token_policy from anon, authenticated;

create table if not exists public.ln_token_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  order_id uuid references public.subscription_requests(id) on delete restrict,
  entry_type text not null check (entry_type in ('purchase_reward','reversal','spend','admin_adjustment')),
  amount_ln numeric(18,6) not null check (amount_ln <> 0),
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ln_token_ledger_user_created_idx
  on public.ln_token_ledger(user_id, created_at desc);
alter table public.ln_token_ledger enable row level security;
revoke all on public.ln_token_ledger from anon;
grant select on public.ln_token_ledger to authenticated;
drop policy if exists ln_token_ledger_select_own on public.ln_token_ledger;
create policy ln_token_ledger_select_own on public.ln_token_ledger
  for select to authenticated using ((select auth.uid()) = user_id);

comment on table public.economy_market_memberships is
  'Explicit user-selected economic track. Selection becomes immutable after the first confirmed paid subscription order.';
comment on table public.economy_product_prices is
  'Independent product prices for Market A and Market B; no cross-market calculations.';
comment on table public.economy_plan_x_events is
  'Plan X support events are restricted to Market B; only the two explicitly configured cycles are supported until more thresholds are approved.';
comment on table public.ln_token_ledger is
  'Append-only internal reward-credit ledger. Reward issuance is disabled until an administrator configures the policy.';

commit;
