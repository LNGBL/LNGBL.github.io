-- LangBlue main subscription catalogue and daily renewal pricing.
-- All price_irt / amount_irt values in this workflow are stored and displayed as Toman
-- for compatibility with the legacy column names.

begin;

alter table public.plans
  add column if not exists duration_hours integer not null default 0,
  add column if not exists category text not null default 'monthly';

alter table public.plans
  drop constraint if exists plans_duration_hours_check,
  drop constraint if exists plans_category_check;

alter table public.plans
  add constraint plans_duration_hours_check
    check (duration_hours between 0 and 23),
  add constraint plans_category_check
    check (category in ('trial','daily','monthly','annual'));

update public.plans
set category='trial', duration_hours=0
where id like 'trial_%';

insert into public.plans (id,label,days,months,price_irt,active,duration_hours,category)
values
  ('irt_7d','۷ روز و ۵ ساعت',7,null,210000,true,5,'daily'),
  ('irt_14d','۱۴ روز و ۵ ساعت',14,null,410000,true,5,'daily'),
  ('irt_21d','۲۱ روز و ۵ ساعت',21,null,610000,true,5,'daily'),
  ('irt_28d5h','۲۸ روز و ۵ ساعت',28,null,650000,true,5,'daily'),
  ('irt_1m','۱ ماهه',30,1,700000,true,0,'monthly'),
  ('irt_3m','۳ ماهه',90,3,760000,true,0,'monthly'),
  ('irt_4m','۴ ماهه',120,4,810000,true,0,'monthly'),
  ('irt_6m','۶ ماهه',180,6,910000,true,0,'monthly'),
  ('irt_12m','۱۲ ماهه',365,12,1110000,true,0,'monthly'),
  ('irt_1y','۱ ساله',365,12,1450000,true,0,'annual'),
  ('irt_2y','۲ ساله',730,24,2450000,true,0,'annual'),
  ('irt_3y','۳ ساله',1095,36,4450000,true,0,'annual')
on conflict (id) do update
set label=excluded.label,
    days=excluded.days,
    months=excluded.months,
    price_irt=excluded.price_irt,
    active=true,
    duration_hours=excluded.duration_hours,
    category=excluded.category;

alter table public.subscription_requests
  drop constraint if exists subscription_requests_plan_valid;
alter table public.subscription_requests
  add constraint subscription_requests_plan_valid
  check (plan_id in (
    'irt_7d','irt_14d','irt_21d','irt_28d5h',
    'irt_1m','irt_3m','irt_4m','irt_6m','irt_12m',
    'irt_1y','irt_2y','irt_3y'
  ));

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
    and id in (
      'irt_7d','irt_14d','irt_21d','irt_28d5h',
      'irt_1m','irt_3m','irt_4m','irt_6m','irt_12m',
      'irt_1y','irt_2y','irt_3y'
    );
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

-- Quote calculation is server-side. The first successful payment timestamp is
-- permanent for each user/plan pair; the multiplier never compounds.
create or replace function public.subscription_order_set_quote(
  p_request_id uuid,
  p_admin_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.subscription_requests%rowtype;
  v_plan public.plans%rowtype;
  v_first_payment_at timestamptz;
  v_multiplier numeric(3,1) := 1.0;
  v_amount bigint;
  v_now timestamptz := now();
begin
  if not exists(select 1 from public.platform_admins a where a.user_id=p_admin_user_id) then
    raise exception 'ADMIN_UNAUTHORIZED';
  end if;

  select * into v_request
  from public.subscription_requests
  where id=p_request_id
  for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_request.order_stage <> 'contact_accepted' then
    raise exception 'INVALID_ORDER_STAGE';
  end if;

  select * into v_plan
  from public.plans
  where id=v_request.plan_id and active=true;
  if not found or v_plan.price_irt <= 0 then
    raise exception 'PLAN_UNAVAILABLE';
  end if;

  select min(r.payment_confirmed_at)
  into v_first_payment_at
  from public.subscription_requests r
  where r.requester_user_id=v_request.requester_user_id
    and r.plan_id=v_request.plan_id
    and r.payment_confirmed_at is not null
    and r.id<>v_request.id;

  if v_plan.category='daily' and v_first_payment_at is not null then
    if v_now <= v_first_payment_at + interval '6 months' then
      v_multiplier := 1.5;
    else
      v_multiplier := 4.5;
    end if;
  end if;

  v_amount := ceil(v_plan.price_irt * v_multiplier)::bigint;

  update public.subscription_requests
  set amount_irt=v_amount,
      order_stage='awaiting_payment',
      updated_at=v_now
  where id=v_request.id
    and order_stage='contact_accepted';

  if not found then raise exception 'INVALID_ORDER_STAGE'; end if;

  insert into public.subscription_order_events(
    request_id,actor_user_id,event_type,previous_stage,new_stage,metadata
  ) values (
    v_request.id,p_admin_user_id,'quote_set','contact_accepted','awaiting_payment',
    jsonb_build_object(
      'base_price_toman',v_plan.price_irt,
      'amount_toman',v_amount,
      'multiplier',v_multiplier,
      'first_successful_payment_at',v_first_payment_at,
      'plan_category',v_plan.category
    )
  );

  return jsonb_build_object(
    'ok',true,
    'amount_toman',v_amount,
    'base_price_toman',v_plan.price_irt,
    'multiplier',v_multiplier,
    'first_payment_at',v_first_payment_at,
    'plan_category',v_plan.category
  );
end;
$$;
revoke all on function public.subscription_order_set_quote(uuid,uuid) from public,anon,authenticated;
grant execute on function public.subscription_order_set_quote(uuid,uuid) to service_role;

-- Apply the five-hour extension to daily plans at redemption time.
create or replace function public.redeem_activation_code(
  p_user_id uuid,
  p_code_hash text,
  p_product_ids text[]
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    else v_starts_at+(v_plan.days*interval '1 day')+(coalesce(v_plan.duration_hours,0)*interval '1 hour')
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
    'plan',jsonb_build_object('id',v_plan.id,'label',v_plan.label,'days',v_plan.days,'months',v_plan.months,'duration_hours',v_plan.duration_hours,'price_irt',v_plan.price_irt)
  );
end;
$$;
revoke all on function public.redeem_activation_code(uuid,text,text[]) from public,anon,authenticated;
grant execute on function public.redeem_activation_code(uuid,text,text[]) to service_role;

commit;
