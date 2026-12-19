-- Private, order-scoped Community Membership inbox.
create table if not exists public.community_membership_orders (
  id uuid primary key default gen_random_uuid(),
  request_ref text not null unique default ('CM-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  requester_user_id uuid not null references auth.users(id) on delete cascade,
  official_user_id uuid not null references auth.users(id),
  plan_id text not null references public.community_subscription_plans(plan_id),
  plan_price_toman bigint not null check (plan_price_toman > 0),
  renewal_count integer not null default 0 check (renewal_count >= 0),
  requested_items text not null check (char_length(requested_items) between 5 and 5000),
  quantity text not null check (char_length(quantity) between 1 and 300),
  order_stage text not null default 'requested' check (order_stage in ('requested','quoted','payment_reported','payment_confirmed','delivery_wait','delivered','overdue','cancelled')),
  quote_toman bigint check (quote_toman is null or quote_toman > 0),
  payment_instructions text,
  payment_reported_at timestamptz,
  payment_confirmed_at timestamptz,
  delivery_due_at timestamptz,
  delivered_at timestamptz,
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_membership_orders_requester_idx on public.community_membership_orders(requester_user_id, created_at desc);
create index if not exists community_membership_orders_due_idx on public.community_membership_orders(order_stage, delivery_due_at);
create table if not exists public.community_membership_messages (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.community_membership_orders(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id),
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists community_membership_messages_order_idx on public.community_membership_messages(order_id, created_at);
alter table public.community_membership_orders enable row level security;
alter table public.community_membership_messages enable row level security;
drop policy if exists community_membership_orders_participant_read on public.community_membership_orders;
create policy community_membership_orders_participant_read on public.community_membership_orders for select to authenticated using (
 requester_user_id=(select auth.uid()) or exists(select 1 from public.platform_admins a where a.user_id=(select auth.uid()))
);
drop policy if exists community_membership_messages_participant_read on public.community_membership_messages;
create policy community_membership_messages_participant_read on public.community_membership_messages for select to authenticated using (
 exists(select 1 from public.community_membership_orders o where o.id=order_id and (
  o.requester_user_id=(select auth.uid()) or exists(select 1 from public.platform_admins a where a.user_id=(select auth.uid()))
 ))
);
revoke all on public.community_membership_orders from anon,authenticated;
revoke all on public.community_membership_messages from anon,authenticated;
grant select on public.community_membership_orders to authenticated;
grant select on public.community_membership_messages to authenticated;
grant usage,select on sequence public.community_membership_messages_id_seq to service_role;
grant all on public.community_membership_orders to service_role;
grant all on public.community_membership_messages to service_role;
