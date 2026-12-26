create extension if not exists pgcrypto;

create table if not exists public.langblue_international_orders (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null check (plan_id in ('21d','3m','6m','12m')),
  duration_days integer not null,
  base_stars integer not null,
  markup_percent integer not null check (markup_percent in (1,4,7,10)),
  final_stars integer not null,
  country_code char(2) not null,
  tier smallint not null check (tier between 1 and 4),
  ip_risk_score integer not null default 0,
  ip_risk_flags jsonb not null default '[]'::jsonb,
  start_token_hash text not null unique,
  activation_code_hash text unique,
  telegram_user_id bigint,
  phone_verified boolean not null default false,
  telegram_payment_charge_id text unique,
  provider_payment_charge_id text,
  status text not null default 'pending' check (status in ('pending','paid','redeemed','cancelled','expired')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  redeemed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '20 minutes')
);

create index if not exists lbi_orders_user_status_idx on public.langblue_international_orders(user_id,status);
create index if not exists lbi_orders_created_idx on public.langblue_international_orders(created_at desc);

alter table public.langblue_international_orders enable row level security;
-- No client policies: only the trusted Python service accesses this table with the service-role key.
