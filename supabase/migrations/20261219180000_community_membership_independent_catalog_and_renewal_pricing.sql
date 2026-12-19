-- Independent Community Membership catalogue, secure code support and 21-day renewal pricing.
insert into public.plans (id,label,days,months,price_irt,active) values
 ('community_21d','Community Membership · ۲۱ روزه',21,null,0,true),
 ('community_3m','Community Membership · ۳ ماهه',90,3,0,true),
 ('community_6m','Community Membership · ۶ ماهه',180,6,0,true),
 ('community_12m','Community Membership · ۱۲ ماهه',365,12,0,true)
on conflict (id) do update set label=excluded.label,days=excluded.days,months=excluded.months,active=true;

create table if not exists public.community_membership_plans (
 plan_id text primary key references public.plans(id) on delete restrict,
 price_toman bigint not null check (price_toman >= 0),
 active boolean not null default true,
 display_order integer not null,
 description text not null default '',
 created_at timestamptz not null default now()
);
insert into public.community_membership_plans(plan_id,price_toman,display_order,description) values
 ('community_21d',750000,1,'۲۱ روزه؛ شارژ مجدد بر اساس سابقه و فاصله از انقضا محاسبه می‌شود.'),
 ('community_3m',450000,2,'عضویت سه‌ماهه'),
 ('community_6m',650000,3,'عضویت شش‌ماهه'),
 ('community_12m',1320000,4,'عضویت دوازده‌ماهه')
on conflict (plan_id) do update set price_toman=excluded.price_toman,display_order=excluded.display_order,description=excluded.description,active=true;

create table if not exists public.community_membership_state (
 user_id uuid primary key references auth.users(id) on delete cascade,
 current_expires_at timestamptz,
 last_21d_price_toman bigint,
 last_21d_expires_at timestamptz,
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 constraint community_membership_state_price_check
 check (last_21d_price_toman is null or last_21d_price_toman between 750000 and 1800000)
);
create table if not exists public.community_membership_history (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 subscription_id uuid not null unique references public.subscriptions(id) on delete restrict,
 activation_code_id bigint references public.activation_codes(id) on delete set null,
 plan_id text not null references public.community_membership_plans(plan_id),
 price_toman bigint not null check (price_toman >= 0),
 starts_at timestamptz not null,
 expires_at timestamptz not null,
 created_at timestamptz not null default now()
);
create index if not exists community_membership_history_user_idx on public.community_membership_history(user_id,created_at desc);

alter table public.community_membership_plans enable row level security;
alter table public.community_membership_state enable row level security;
alter table public.community_membership_history enable row level security;
revoke all on public.community_membership_plans from public,anon,authenticated;
revoke all on public.community_membership_state from public,anon,authenticated;
revoke all on public.community_membership_history from public,anon,authenticated;
grant all on public.community_membership_plans to service_role;
grant all on public.community_membership_state to service_role;
grant all on public.community_membership_history to service_role;

create or replace function public.community_membership_quote(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_state public.community_membership_state%rowtype;
 v_21d_price bigint := 750000;
 v_result jsonb;
begin
 if p_user_id is null then raise exception 'AUTH_REQUIRED'; end if;
 select * into v_state from public.community_membership_state where user_id=p_user_id;
 if found and v_state.last_21d_price_toman is not null
   and v_state.last_21d_expires_at is not null
   and v_state.last_21d_expires_at + interval '6 months' >= now() then
   v_21d_price := least(v_state.last_21d_price_toman + 350000,1800000);
 end if;
 select jsonb_agg(jsonb_build_object(
   'plan_id',cp.plan_id,'label',p.label,'days',p.days,'months',p.months,
   'price_toman',case when cp.plan_id='community_21d' then v_21d_price else cp.price_toman end,
   'currency','TOMAN','description',cp.description
 ) order by cp.display_order) into v_result
 from public.community_membership_plans cp join public.plans p on p.id=cp.plan_id
 where cp.active=true and p.active=true;
 return coalesce(v_result,'[]'::jsonb);
end; $$;
revoke all on function public.community_membership_quote(uuid) from public,anon,authenticated;
grant execute on function public.community_membership_quote(uuid) to service_role;

create or replace function public.redeem_activation_code(p_user_id uuid,p_code_hash text,p_product_ids text[])
returns jsonb language plpgsql security definer set search_path='public' as $function$
declare
 v_code public.activation_codes%rowtype;
 v_plan public.plans%rowtype;
 v_subscription public.subscriptions%rowtype;
 v_products text[];
 v_starts_at timestamptz;
 v_expires_at timestamptz;
 v_is_community boolean := false;
 v_state public.community_membership_state%rowtype;
 v_membership_price bigint := 0;
begin
 select * into v_code from public.activation_codes where code_hash=p_code_hash for update;
 if not found then return jsonb_build_object('ok',false,'error','INVALID_CODE'); end if;
 if not v_code.active then return jsonb_build_object('ok',false,'error','CODE_INACTIVE'); end if;
 if v_code.uses>=v_code.max_uses then return jsonb_build_object('ok',false,'error','CODE_ALREADY_USED'); end if;
 if v_code.expires_at is not null and v_code.expires_at<=now() then return jsonb_build_object('ok',false,'error','CODE_EXPIRED'); end if;
 select * into v_plan from public.plans where id=v_code.plan_id and active=true;
 if not found then return jsonb_build_object('ok',false,'error','PLAN_UNAVAILABLE'); end if;
 v_is_community := exists(select 1 from public.community_membership_plans cp where cp.plan_id=v_code.plan_id and cp.active=true);
 if v_is_community then
   if coalesce(cardinality(p_product_ids),0)>0 or coalesce(cardinality(v_code.product_ids),0)>0 then return jsonb_build_object('ok',false,'error','PRODUCT_NOT_INCLUDED'); end if;
   v_products := '{}'::text[];
 else
   if coalesce(array_length(p_product_ids,1),0)=0 then
     v_products:=array(select distinct x from unnest(coalesce(v_code.product_ids,'{}'::text[])) as x);
   else
     v_products:=array(select distinct x from unnest(p_product_ids) as x where x=any(v_code.product_ids));
   end if;
   if coalesce(array_length(v_products,1),0)=0 then return jsonb_build_object('ok',false,'error','PRODUCT_NOT_INCLUDED'); end if;
 end if;
 if v_plan.days<=0 then return jsonb_build_object('ok',false,'error','INVALID_PLAN'); end if;
 if coalesce(v_code.order_reserved,false) and not exists(
   select 1 from public.subscription_requests r where r.activation_code_ref=v_code.id::text
    and r.learner_user_id=p_user_id and r.order_stage in ('code_ready','delivered')
 ) then return jsonb_build_object('ok',false,'error','CODE_NOT_ASSIGNED_TO_USER'); end if;
 if v_is_community then
   insert into public.community_membership_state(user_id) values(p_user_id) on conflict(user_id) do nothing;
   select * into v_state from public.community_membership_state where user_id=p_user_id for update;
   v_starts_at:=greatest(now(),coalesce(v_state.current_expires_at,now()));
   v_expires_at:=case when coalesce(v_plan.months,0)>0 then v_starts_at+make_interval(months=>v_plan.months) else v_starts_at+(v_plan.days*interval '1 day') end;
   if v_code.plan_id='community_21d' then
     v_membership_price:=750000;
     if v_state.last_21d_price_toman is not null and v_state.last_21d_expires_at is not null
       and v_state.last_21d_expires_at+interval '6 months'>=now() then
       v_membership_price:=least(v_state.last_21d_price_toman+350000,1800000);
     end if;
   else
     select price_toman into v_membership_price from public.community_membership_plans where plan_id=v_code.plan_id and active=true;
   end if;
 else
   v_starts_at:=now();
   v_expires_at:=case when coalesce(v_plan.months,0)>0 then v_starts_at+make_interval(months=>v_plan.months) else v_starts_at+(v_plan.days*interval '1 day') end;
 end if;
 insert into public.subscriptions(user_id,plan_id,product_ids,activation_code_id,status,starts_at,expires_at)
 values(p_user_id,v_plan.id,v_products,v_code.id,'active',v_starts_at,v_expires_at) returning * into v_subscription;
 update public.activation_codes set uses=uses+1,used=(uses+1>=max_uses),used_at=now(),order_reserved=false where id=v_code.id;
 if v_is_community then
   update public.community_membership_state set current_expires_at=v_expires_at,
    last_21d_price_toman=case when v_code.plan_id='community_21d' then v_membership_price else last_21d_price_toman end,
    last_21d_expires_at=case when v_code.plan_id='community_21d' then v_expires_at else last_21d_expires_at end,
    updated_at=now() where user_id=p_user_id;
   insert into public.community_membership_history(user_id,subscription_id,activation_code_id,plan_id,price_toman,starts_at,expires_at)
   values(p_user_id,v_subscription.id,v_code.id,v_code.plan_id,v_membership_price,v_starts_at,v_expires_at);
 end if;
 update public.subscription_requests set order_stage='delivered',status='approved',reviewed_at=now(),updated_at=now()
 where activation_code_ref=v_code.id::text and learner_user_id=p_user_id;
 return jsonb_build_object('ok',true,
  'subscription',jsonb_build_object('id',v_subscription.id,'user_id',v_subscription.user_id,'plan_id',v_subscription.plan_id,'product_ids',v_subscription.product_ids,'status',v_subscription.status,'starts_at',v_subscription.starts_at,'expires_at',v_subscription.expires_at),
  'plan',jsonb_build_object('id',v_plan.id,'label',v_plan.label,'days',v_plan.days,'months',v_plan.months,'price_irt',v_plan.price_irt),
  'community_membership',case when v_is_community then jsonb_build_object('price_toman',v_membership_price,'currency','TOMAN','starts_at',v_starts_at,'expires_at',v_expires_at) else null end
 );
end; $function$;
revoke all on function public.redeem_activation_code(uuid,text,text[]) from public,anon,authenticated;
grant execute on function public.redeem_activation_code(uuid,text,text[]) to service_role;
