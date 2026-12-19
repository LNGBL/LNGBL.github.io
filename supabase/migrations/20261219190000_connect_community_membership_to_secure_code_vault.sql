-- Connect Community Membership to its existing native subscription and code system.
alter table public.community_subscription_plans
 add column if not exists duration_days smallint,
 add column if not exists price_toman bigint;
alter table public.community_subscription_plans alter column duration_months drop not null;
alter table public.community_subscription_plans drop constraint if exists community_subscription_plans_duration_months_check;
alter table public.community_subscription_plans add constraint community_subscription_plans_duration_months_check check(duration_months is null or duration_months in (3,6,12));
alter table public.community_subscription_plans add constraint community_subscription_plans_duration_shape_check check(
 (duration_months is not null and duration_days is null) or
 (duration_months is null and duration_days is not null and duration_days>0)
);
update public.community_subscription_plans set price_toman=price_irt,
 label=case id when 'community_3m' then 'Community Membership · ۳ ماهه'
 when 'community_6m' then 'Community Membership · ۶ ماهه'
 when 'community_12m' then 'Community Membership · ۱۲ ماهه' else label end
where price_toman is null or id in ('community_3m','community_6m','community_12m');
alter table public.community_subscription_plans alter column price_toman set not null;
insert into public.community_subscription_plans(id,label,duration_months,duration_days,price_irt,price_toman,active)
values('community_21d','Community Membership · ۲۱ روزه',null,21,750000,750000,true)
on conflict(id) do update set label=excluded.label,duration_months=null,duration_days=21,price_irt=750000,price_toman=750000,active=true;

create table if not exists public.community_plan_code_vault(
 community_plan_code_id uuid primary key references public.community_plan_codes(id) on delete cascade,
 ciphertext text not null,iv text not null,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
alter table public.community_plan_code_vault enable row level security;
revoke all on public.community_plan_code_vault from public,anon,authenticated;
grant all on public.community_plan_code_vault to service_role;

drop table if exists public.community_membership_history;
create table public.community_membership_history(
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 community_subscription_id uuid not null unique references public.community_subscriptions(id) on delete restrict,
 community_plan_code_id uuid references public.community_plan_codes(id) on delete set null,
 plan_id text not null references public.community_subscription_plans(id),
 price_toman bigint not null check(price_toman>=0),
 starts_at timestamptz not null,expires_at timestamptz not null,
 created_at timestamptz not null default now()
);
create index if not exists community_membership_history_user_idx on public.community_membership_history(user_id,created_at desc);
alter table public.community_membership_history enable row level security;
revoke all on public.community_membership_history from public,anon,authenticated;
grant all on public.community_membership_history to service_role;

create or replace function public.community_membership_quote(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_state public.community_membership_state%rowtype; v_21d_price bigint:=750000; v_result jsonb;
begin
 if p_user_id is null then raise exception 'AUTH_REQUIRED'; end if;
 select * into v_state from public.community_membership_state where user_id=p_user_id;
 if found and v_state.last_21d_price_toman is not null and v_state.current_expires_at is not null
   and v_state.current_expires_at+interval '6 months'>=now() then
   v_21d_price:=least(v_state.last_21d_price_toman+350000,1800000);
 end if;
 select jsonb_agg(jsonb_build_object('plan_id',p.id,'label',p.label,'duration_months',p.duration_months,
  'duration_days',p.duration_days,'price_toman',case when p.id='community_21d' then v_21d_price else p.price_toman end,
  'currency','TOMAN') order by case p.id when 'community_21d' then 1 when 'community_3m' then 2 when 'community_6m' then 3 else 4 end)
 into v_result from public.community_subscription_plans p where p.active=true;
 return coalesce(v_result,'[]'::jsonb);
end; $$;
revoke all on function public.community_membership_quote(uuid) from public,anon,authenticated;
grant execute on function public.community_membership_quote(uuid) to service_role;

drop function if exists public.community_redeem_plan_code(text);
create function public.community_redeem_plan_code(p_code text)
returns table(plan_id text,expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare
 v_code public.community_plan_codes%rowtype; v_months integer; v_days integer; v_price bigint;
 v_expiry timestamptz; v_starts_at timestamptz; v_user uuid:=(select auth.uid());
 v_state public.community_membership_state%rowtype; v_subscription_id uuid;
begin
 if v_user is null then raise exception 'Authentication required.' using errcode='42501'; end if;
 if p_code is null or length(trim(p_code))<8 or length(trim(p_code))>80 then raise exception 'Invalid activation code.' using errcode='22023'; end if;
 select * into v_code from public.community_plan_codes
 where code_hash=encode(extensions.digest(upper(trim(p_code)),'sha256'),'hex')
  and active=true and redeemed_at is null and (expires_at is null or expires_at>now())
 for update;
 if not found then raise exception 'Invalid or already used activation code.' using errcode='22023'; end if;
 select duration_months,duration_days,price_toman into v_months,v_days,v_price
 from public.community_subscription_plans where id=v_code.plan_id and active=true;
 if not found then raise exception 'Plan is not available.' using errcode='22023'; end if;
 insert into public.community_membership_state(user_id) values(v_user) on conflict(user_id) do nothing;
 select * into v_state from public.community_membership_state where user_id=v_user for update;
 select greatest(coalesce(max(s.expires_at),now()),now()) into v_starts_at
 from public.community_subscriptions s where s.user_id=v_user and s.status='active';
 if v_months is not null then v_expiry:=v_starts_at+make_interval(months=>v_months);
 elsif v_days is not null then v_expiry:=v_starts_at+make_interval(days=>v_days);
 else raise exception 'Plan duration is invalid.' using errcode='22023'; end if;
 if v_code.plan_id='community_21d' then
  v_price:=750000;
  if v_state.last_21d_price_toman is not null and v_state.current_expires_at is not null
   and v_state.current_expires_at+interval '6 months'>=now() then
   v_price:=least(v_state.last_21d_price_toman+350000,1800000);
  end if;
 end if;
 update public.community_plan_codes set redeemed_by=v_user,redeemed_at=now() where id=v_code.id;
 insert into public.community_subscriptions(user_id,plan_id,starts_at,expires_at)
 values(v_user,v_code.plan_id,v_starts_at,v_expiry) returning id into v_subscription_id;
 update public.community_membership_state set current_expires_at=v_expiry,
  last_21d_price_toman=case when v_code.plan_id='community_21d' then v_price else last_21d_price_toman end,
  last_21d_expires_at=case when v_code.plan_id='community_21d' then v_expiry else last_21d_expires_at end,
  updated_at=now() where user_id=v_user;
 insert into public.community_membership_history(user_id,community_subscription_id,community_plan_code_id,plan_id,price_toman,starts_at,expires_at)
 values(v_user,v_subscription_id,v_code.id,v_code.plan_id,v_price,v_starts_at,v_expiry);
 return query select v_code.plan_id,v_expiry;
end; $$;
revoke all on function public.community_redeem_plan_code(text) from public,anon;
grant execute on function public.community_redeem_plan_code(text) to authenticated;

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

drop table if exists public.community_membership_plans;
delete from public.plans p where p.id in ('community_21d','community_3m','community_6m','community_12m')
 and not exists(select 1 from public.activation_codes ac where ac.plan_id=p.id);
