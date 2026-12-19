-- LangBlue paid subscription order workflow (additive, production-safe).
-- Paid catalogue: 21 days, 1/3/6/12 calendar months. Trial plans remain separate.
-- Contact windows are enforced by the Edge Function in Asia/Tehran.

insert into public.plans (id,label,days,months,price_irt,active)
values
  ('irt_21d','۲۱ روزه',21,null,0,true),
  ('irt_1m','۱ ماهه',30,1,0,true),
  ('irt_3m','۳ ماهه',90,3,0,true),
  ('irt_6m','۶ ماهه',180,6,0,true),
  ('irt_12m','۱۲ ماهه',365,12,0,true)
on conflict (id) do update
set label=excluded.label,
    days=excluded.days,
    months=excluded.months,
    active=true;

-- The one-month price is intentionally left at zero until the owner sets the
-- commercial quote in the admin workflow. Orders are not payable at zero.
update public.plans set active=false where id in ('irt_7d','irt_14d');

alter table public.subscription_requests
  drop constraint if exists subscription_requests_plan_valid;
alter table public.subscription_requests
  add constraint subscription_requests_plan_valid
  check (plan_id in ('irt_21d','irt_1m','irt_3m','irt_6m','irt_12m'));

-- Retire legacy 7/14-day activation codes without deleting historical records.
update public.activation_codes set active=false,code=null where plan_id in ('irt_7d','irt_14d');
update public.activation_codes set code=null
where code is not null and (active=false or coalesce(uses,0)>=coalesce(max_uses,1) or (expires_at is not null and expires_at<=now()));
alter table public.activation_codes
  add column if not exists order_reserved boolean not null default false;

alter table public.subscription_requests
  add column if not exists order_stage text,
  add column if not exists service_week_start date,
  add column if not exists capacity_status text,
  add column if not exists initial_image_path text,
  add column if not exists initial_image_uploaded_at timestamptz,
  add column if not exists country_code text,
  add column if not exists ip_hash text,
  add column if not exists contact_requested_at timestamptz,
  add column if not exists contact_accepted_at timestamptz,
  add column if not exists payment_confirmed_at timestamptz,
  add column if not exists auto_delivery_enabled boolean not null default false,
  add column if not exists auto_delivery_due_at timestamptz,
  add column if not exists activation_code_ref text,
  add column if not exists code_assigned_at timestamptz,
  add column if not exists code_delivered_at timestamptz,
  add column if not exists last_delivery_attempt_at timestamptz,
  add column if not exists delivery_attempts integer not null default 0,
  add column if not exists last_delivery_error text;

alter table public.subscription_requests
  drop constraint if exists subscription_requests_order_stage_check,
  drop constraint if exists subscription_requests_capacity_status_check,
  drop constraint if exists subscription_requests_country_code_check;
alter table public.subscription_requests
  add constraint subscription_requests_order_stage_check
  check (order_stage is null or order_stage in (
    'queued','contact_window_wait','contact_requested','contact_accepted',
    'awaiting_payment','payment_confirmed','delivery_wait','code_ready',
    'delivered','delivery_blocked','cancelled','rejected'
  )),
  add constraint subscription_requests_capacity_status_check
  check (capacity_status is null or capacity_status in (
    'admitted','waitlisted','random_selected','deferred','cancelled'
  )),
  add constraint subscription_requests_country_code_check
  check (country_code is null or country_code = 'IR');

create unique index if not exists subscription_requests_activation_code_ref_uq
  on public.subscription_requests(activation_code_ref)
  where activation_code_ref is not null;
create unique index if not exists subscription_requests_one_open_per_learner_uq
  on public.subscription_requests(learner_user_id)
  where order_stage in (
    'queued','contact_window_wait','contact_requested','contact_accepted',
    'awaiting_payment','payment_confirmed','delivery_wait','code_ready','delivery_blocked'
  );
create index if not exists subscription_requests_order_queue_idx
  on public.subscription_requests(service_week_start,capacity_status,created_at)
  where order_stage in ('queued','contact_window_wait');
create index if not exists subscription_requests_auto_delivery_idx
  on public.subscription_requests(auto_delivery_due_at)
  where auto_delivery_enabled=true and activation_code_ref is null;

create table if not exists public.subscription_order_weeks (
  week_start date primary key,
  base_capacity integer not null default 50 check (base_capacity=50),
  extra_capacity integer not null default 0 check (extra_capacity in (0,10)),
  random_selection_at timestamptz,
  random_selection_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscription_order_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.subscription_requests(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (char_length(event_type) between 2 and 60),
  previous_stage text,
  new_stage text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists subscription_order_events_request_idx
  on public.subscription_order_events(request_id,created_at);

-- Plain activation codes are never stored in plaintext at rest in this vault.
-- AES-256-GCM ciphertext and IV are decrypted only inside the Edge Function.
create table if not exists public.subscription_code_vault (
  activation_code_ref text primary key,
  ciphertext text not null,
  iv text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.subscription_ip_denylist (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
  reason text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.subscription_order_weeks enable row level security;
alter table public.subscription_order_events enable row level security;
alter table public.subscription_code_vault enable row level security;
alter table public.subscription_ip_denylist enable row level security;
revoke all on public.subscription_order_weeks from public,anon,authenticated;
revoke all on public.subscription_order_events from public,anon,authenticated;
revoke all on public.subscription_code_vault from public,anon,authenticated;
revoke all on public.subscription_ip_denylist from public,anon,authenticated;
revoke all on public.subscription_requests from public,anon,authenticated;
grant all on public.subscription_order_weeks to service_role;
grant all on public.subscription_order_events to service_role;
grant all on public.subscription_code_vault to service_role;
grant all on public.subscription_ip_denylist to service_role;
grant all on public.subscription_requests to service_role;

create or replace function public.subscription_order_create(
  p_user_id uuid,
  p_plan_id text,
  p_product_ids text[],
  p_initial_image_path text,
  p_country_code text,
  p_ip_hash text,
  p_request_hash text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.plans%rowtype;
  v_week_start date;
  v_used integer;
  v_capacity_limit integer;
  v_capacity_status text;
  v_request public.subscription_requests%rowtype;
begin
  if p_user_id is null or p_country_code is distinct from 'IR' then
    raise exception 'IRAN_ONLY';
  end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'IP_IDENTITY_UNAVAILABLE';
  end if;
  if exists(select 1 from public.subscription_ip_denylist d where d.ip_hash=p_ip_hash and d.active=true) then
    raise exception 'IP_BLOCKED';
  end if;
  if p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_REQUEST_HASH';
  end if;
  if coalesce(cardinality(p_product_ids),0) not between 1 and 7 then
    raise exception 'INVALID_PRODUCTS';
  end if;
  if exists (
    select 1 from unnest(p_product_ids) x
    where not exists(select 1 from public.products p where p.id=x and p.active=true)
  ) then
    raise exception 'PRODUCT_UNAVAILABLE';
  end if;
  if (select count(*) from public.subscription_requests r
      where r.ip_hash=p_ip_hash and r.created_at>now()-interval '10 minutes'
        and r.order_stage not in ('cancelled','rejected')) >= 3 then
    raise exception 'IP_RATE_LIMITED';
  end if;
  if p_initial_image_path is null
    or p_initial_image_path !~ ('^' || p_user_id::text || '/orders/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')
  then
    raise exception 'INVALID_INITIAL_IMAGE';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id='langblue-payment-receipts'
      and o.name=p_initial_image_path
  ) then
    raise exception 'INITIAL_IMAGE_MISSING';
  end if;

  select * into v_plan
  from public.plans
  where id=p_plan_id
    and active=true
    and id in ('irt_21d','irt_1m','irt_3m','irt_6m','irt_12m');
  if not found then raise exception 'PLAN_UNAVAILABLE'; end if;

  v_week_start := (
    date_trunc('week',(now() at time zone 'Asia/Tehran') + interval '2 days')
    - interval '2 days'
  )::date;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('langblue-subscription-orders:' || v_week_start::text,0)
  );
  insert into public.subscription_order_weeks(week_start)
  values(v_week_start) on conflict(week_start) do nothing;

  select count(*) into v_used
  from public.subscription_requests r
  where r.service_week_start=v_week_start
    and r.capacity_status in ('admitted','random_selected')
    and r.order_stage not in ('cancelled','rejected');
  select 50 + w.extra_capacity into v_capacity_limit
  from public.subscription_order_weeks w where w.week_start=v_week_start;

  v_capacity_status := case when v_used < v_capacity_limit then 'admitted' else 'waitlisted' end;

  insert into public.subscription_requests(
    request_hash,requester_user_id,learner_user_id,product_ids,plan_id,
    status,amount_irt,initial_image_path,initial_image_uploaded_at,
    country_code,ip_hash,service_week_start,capacity_status,order_stage
  ) values (
    p_request_hash,p_user_id,p_user_id,p_product_ids,p_plan_id,
    'pending_admin_review',0,p_initial_image_path,now(),
    'IR',p_ip_hash,v_week_start,v_capacity_status,'queued'
  ) returning * into v_request;

  insert into public.subscription_order_events(
    request_id,actor_user_id,event_type,new_stage,metadata
  ) values (
    v_request.id,p_user_id,'order_created','queued',
    jsonb_build_object('plan_id',p_plan_id,'capacity_status',v_capacity_status,'week_start',v_week_start)
  );

  return jsonb_build_object(
    'ok',true,'request_id',v_request.id,'request_ref',v_request.request_ref,
    'order_stage',v_request.order_stage,'capacity_status',v_capacity_status,
    'service_week_start',v_week_start
  );
end;
$$;
revoke all on function public.subscription_order_create(uuid,text,text[],text,text,text,text) from public,anon,authenticated;
grant execute on function public.subscription_order_create(uuid,text,text[],text,text,text,text) to service_role;

create or replace function public.subscription_order_random_select(
  p_week_start date,
  p_admin_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_week public.subscription_order_weeks%rowtype;
  v_selected integer;
  v_current_week_start date;
begin
  if not exists(select 1 from public.platform_admins a where a.user_id=p_admin_user_id) then
    raise exception 'ADMIN_UNAUTHORIZED';
  end if;
  v_current_week_start := (
    date_trunc('week',(now() at time zone 'Asia/Tehran') + interval '2 days')
    - interval '2 days'
  )::date;
  if p_week_start is distinct from v_current_week_start then raise exception 'WEEK_NOT_CURRENT'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('langblue-subscription-orders:' || p_week_start::text,0)
  );
  select * into v_week from public.subscription_order_weeks
  where week_start=p_week_start for update;
  if not found then raise exception 'WEEK_NOT_FOUND'; end if;
  if v_week.random_selection_at is not null then raise exception 'RANDOM_SELECTION_ALREADY_DONE'; end if;

  update public.subscription_order_weeks
  set extra_capacity=10,random_selection_at=now(),random_selection_by=p_admin_user_id,updated_at=now()
  where week_start=p_week_start;

  with picked as (
    select r.id
    from public.subscription_requests r
    where r.service_week_start=p_week_start
      and r.capacity_status='waitlisted'
      and r.order_stage='queued'
    order by random()
    limit 10
    for update skip locked
  ), updated as (
    update public.subscription_requests r
    set capacity_status='random_selected',updated_at=now()
    from picked p
    where r.id=p.id
    returning r.id
  )
  insert into public.subscription_order_events(request_id,actor_user_id,event_type,previous_stage,new_stage,metadata)
  select u.id,p_admin_user_id,'random_selected','queued','queued',jsonb_build_object('week_start',p_week_start)
  from updated u;

  get diagnostics v_selected = row_count;
  return jsonb_build_object('ok',true,'week_start',p_week_start,'selected',v_selected,'extra_capacity',10);
end;
$$;
revoke all on function public.subscription_order_random_select(date,uuid) from public,anon,authenticated;
grant execute on function public.subscription_order_random_select(date,uuid) to service_role;

create or replace function public.subscription_order_confirm_payment(
  p_request_id uuid,
  p_admin_user_id uuid,
  p_auto_delivery boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.subscription_requests%rowtype;
  v_due timestamptz;
begin
  if not exists(select 1 from public.platform_admins a where a.user_id=p_admin_user_id) then
    raise exception 'ADMIN_UNAUTHORIZED';
  end if;
  select * into v_request from public.subscription_requests
  where id=p_request_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_request.order_stage not in ('awaiting_payment','contact_accepted') then
    raise exception 'INVALID_ORDER_STAGE';
  end if;
  if v_request.amount_irt is null or v_request.amount_irt<=0 then
    raise exception 'QUOTE_REQUIRED';
  end if;
  if v_request.receipt_path is null or not exists(
    select 1 from storage.objects o
    where o.bucket_id='langblue-payment-receipts' and o.name=v_request.receipt_path
  ) then
    raise exception 'PAYMENT_RECEIPT_REQUIRED';
  end if;

  v_due := case when p_auto_delivery then now()+interval '48 hours' else null end;
  update public.subscription_requests
  set payment_confirmed_at=now(),
      auto_delivery_enabled=p_auto_delivery,
      auto_delivery_due_at=v_due,
      order_stage=case when p_auto_delivery then 'delivery_wait' else 'payment_confirmed' end,
      updated_at=now()
  where id=p_request_id;

  insert into public.subscription_order_events(request_id,actor_user_id,event_type,previous_stage,new_stage,metadata)
  values(p_request_id,p_admin_user_id,'payment_confirmed',v_request.order_stage,
    case when p_auto_delivery then 'delivery_wait' else 'payment_confirmed' end,
    jsonb_build_object('auto_delivery',p_auto_delivery,'due_at',v_due));

  return jsonb_build_object('ok',true,'payment_confirmed_at',now(),'auto_delivery_due_at',v_due);
end;
$$;
revoke all on function public.subscription_order_confirm_payment(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.subscription_order_confirm_payment(uuid,uuid,boolean) to service_role;

create or replace function public.subscription_order_claim_code(
  p_request_id uuid,
  p_admin_user_id uuid default null,
  p_auto boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.subscription_requests%rowtype;
  v_code_ref text;
  v_ciphertext text;
  v_iv text;
begin
  if not p_auto and not exists(
    select 1 from public.platform_admins a where a.user_id=p_admin_user_id
  ) then raise exception 'ADMIN_UNAUTHORIZED'; end if;

  select * into v_request from public.subscription_requests
  where id=p_request_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_request.payment_confirmed_at is null then raise exception 'PAYMENT_NOT_CONFIRMED'; end if;
  if p_auto and (v_request.auto_delivery_enabled is not true
    or v_request.auto_delivery_due_at is null
    or v_request.auto_delivery_due_at>now()) then
    raise exception 'AUTO_DELIVERY_NOT_DUE';
  end if;
  if not p_auto and v_request.order_stage not in ('payment_confirmed','delivery_wait','delivery_blocked') then
    raise exception 'INVALID_ORDER_STAGE';
  end if;

  if v_request.activation_code_ref is not null then
    select v.activation_code_ref,v.ciphertext,v.iv
      into v_code_ref,v_ciphertext,v_iv
    from public.subscription_code_vault v
    where v.activation_code_ref=v_request.activation_code_ref;
    if not found then raise exception 'CODE_VAULT_ENTRY_MISSING'; end if;
    return jsonb_build_object('ok',true,'activation_code_ref',v_code_ref,'ciphertext',v_ciphertext,'iv',v_iv,'already_assigned',true);
  end if;

  select ac.id::text,v.ciphertext,v.iv
    into v_code_ref,v_ciphertext,v_iv
  from public.activation_codes ac
  join public.subscription_code_vault v on v.activation_code_ref=ac.id::text
  where ac.plan_id=v_request.plan_id
    and coalesce(ac.product_ids,'{}'::text[]) @> v_request.product_ids
    and v_request.product_ids @> coalesce(ac.product_ids,'{}'::text[])
    and ac.active=true
    and coalesce(ac.order_reserved,false)=false
    and coalesce(ac.uses,0)=0
    and coalesce(ac.max_uses,1)=1
    and (ac.expires_at is null or ac.expires_at>now())
    and not exists(
      select 1 from public.subscription_requests r
      where r.activation_code_ref=ac.id::text
    )
  order by ac.created_at asc
  limit 1
  for update of ac skip locked;

  if v_code_ref is null then raise exception 'NO_MATCHING_CODE_STOCK'; end if;

  update public.activation_codes set order_reserved=true where id::text=v_code_ref;
  update public.subscription_requests
  set activation_code_ref=v_code_ref,
      code_assigned_at=now(),
      order_stage='code_ready',
      auto_delivery_enabled=false,
      auto_delivery_due_at=null,
      last_delivery_error=null,
      updated_at=now()
  where id=p_request_id;

  insert into public.subscription_order_events(request_id,actor_user_id,event_type,previous_stage,new_stage,metadata)
  values(p_request_id,p_admin_user_id,case when p_auto then 'auto_code_assigned' else 'manual_code_assigned' end,
    v_request.order_stage,'code_ready',jsonb_build_object('activation_code_ref',v_code_ref));

  return jsonb_build_object('ok',true,'activation_code_ref',v_code_ref,'ciphertext',v_ciphertext,'iv',v_iv,'already_assigned',false);
end;
$$;
revoke all on function public.subscription_order_claim_code(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.subscription_order_claim_code(uuid,uuid,boolean) to service_role;

create or replace function public.subscription_order_rollover_waitlist()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_week_start date;
  v_moved integer;
begin
  v_week_start := (
    date_trunc('week',(now() at time zone 'Asia/Tehran') + interval '2 days')
    - interval '2 days'
  )::date;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('langblue-subscription-orders:' || v_week_start::text,0)
  );
  insert into public.subscription_order_weeks(week_start)
  values(v_week_start) on conflict(week_start) do nothing;

  update public.subscription_requests
  set service_week_start=v_week_start,
      capacity_status='waitlisted',
      updated_at=now()
  where service_week_start<v_week_start
    and order_stage in ('queued','contact_window_wait')
    and capacity_status in ('admitted','waitlisted','random_selected');
  get diagnostics v_moved = row_count;

  if not exists(select 1 from public.subscription_order_weeks w where w.week_start=v_week_start and w.random_selection_at is not null) then
    with ranked as (
      select r.id,row_number() over(order by r.created_at,r.id) as rn
      from public.subscription_requests r
      where r.service_week_start=v_week_start
        and r.order_stage in ('queued','contact_window_wait')
        and r.capacity_status in ('admitted','waitlisted')
    )
    update public.subscription_requests r
    set capacity_status=case when ranked.rn<=50 then 'admitted' else 'waitlisted' end,
        updated_at=now()
    from ranked where ranked.id=r.id;
  end if;

  return jsonb_build_object('ok',true,'week_start',v_week_start,'moved',v_moved);
end;
$$;
revoke all on function public.subscription_order_rollover_waitlist() from public,anon,authenticated;
grant execute on function public.subscription_order_rollover_waitlist() to service_role;

-- Correct expiry calculation: month plans use calendar-month arithmetic.
create or replace function public.redeem_activation_code(
  p_user_id uuid,
  p_code_hash text,
  p_product_ids text[]
) returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_code public.activation_codes%rowtype;
  v_plan public.plans%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_products text[];
  v_starts_at timestamptz;
  v_expires_at timestamptz;
begin
  select * into v_code from public.activation_codes where code_hash=p_code_hash for update;
  if not found then return jsonb_build_object('ok',false,'error','INVALID_CODE'); end if;
  if not v_code.active then return jsonb_build_object('ok',false,'error','CODE_INACTIVE'); end if;
  if v_code.uses>=v_code.max_uses then return jsonb_build_object('ok',false,'error','CODE_ALREADY_USED'); end if;
  if v_code.expires_at is not null and v_code.expires_at<=now() then return jsonb_build_object('ok',false,'error','CODE_EXPIRED'); end if;

  if coalesce(array_length(p_product_ids,1),0)=0 then
    v_products:=array(select distinct x from unnest(coalesce(v_code.product_ids,'{}'::text[])) as x);
  else
    v_products:=array(select distinct x from unnest(p_product_ids) as x where x=any(v_code.product_ids));
  end if;
  if coalesce(array_length(v_products,1),0)=0 then return jsonb_build_object('ok',false,'error','PRODUCT_NOT_INCLUDED'); end if;

  select * into v_plan from public.plans where id=v_code.plan_id and active=true;
  if not found then return jsonb_build_object('ok',false,'error','PLAN_UNAVAILABLE'); end if;
  if v_plan.days<=0 then return jsonb_build_object('ok',false,'error','INVALID_PLAN'); end if;
  if coalesce(v_code.order_reserved,false) and not exists (
    select 1 from public.subscription_requests r
    where r.activation_code_ref=v_code.id::text
      and r.learner_user_id=p_user_id
      and r.order_stage in ('code_ready','delivered')
  ) then
    return jsonb_build_object('ok',false,'error','CODE_NOT_ASSIGNED_TO_USER');
  end if;

  v_starts_at:=now();
  v_expires_at:=case
    when coalesce(v_plan.months,0)>0 then v_starts_at+make_interval(months=>v_plan.months)
    else v_starts_at+(v_plan.days*interval '1 day')
  end;

  insert into public.subscriptions(user_id,plan_id,product_ids,activation_code_id,status,starts_at,expires_at)
  values(p_user_id,v_plan.id,v_products,v_code.id,'active',v_starts_at,v_expires_at)
  returning * into v_subscription;

  update public.activation_codes
  set uses=uses+1,used=(uses+1>=max_uses),used_at=now(),order_reserved=false
  where id=v_code.id;
  update public.subscription_requests
  set order_stage='delivered',status='approved',reviewed_at=now(),updated_at=now()
  where activation_code_ref=v_code.id::text and learner_user_id=p_user_id;

  return jsonb_build_object(
    'ok',true,
    'subscription',jsonb_build_object('id',v_subscription.id,'user_id',v_subscription.user_id,'plan_id',v_subscription.plan_id,'product_ids',v_subscription.product_ids,'status',v_subscription.status,'starts_at',v_subscription.starts_at,'expires_at',v_subscription.expires_at),
    'plan',jsonb_build_object('id',v_plan.id,'label',v_plan.label,'days',v_plan.days,'months',v_plan.months,'price_irt',v_plan.price_irt)
  );
end;
$function$;
revoke all on function public.redeem_activation_code(uuid,text,text[]) from public,anon,authenticated;
grant execute on function public.redeem_activation_code(uuid,text,text[]) to service_role;

comment on table public.subscription_order_weeks is
  'Weekly paid-order capacity: 50 guaranteed places and one owner-authorized random draw of up to 10 extra places.';
comment on table public.subscription_code_vault is
  'Encrypted one-time activation-code inventory. Plaintext is never stored in this table.';
comment on column public.subscription_requests.auto_delivery_due_at is
  'Set to payment_confirmed_at + 48 hours only when the owner explicitly enables automatic delivery.';
