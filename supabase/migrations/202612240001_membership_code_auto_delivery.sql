-- Reliable admin-confirmed membership payments and automatic code delivery.
-- The Edge Function decrypts the reserved code and delivers it through the member's private order thread.

alter table public.community_membership_orders
  drop constraint if exists community_membership_orders_order_stage_check;
alter table public.community_membership_orders
  add constraint community_membership_orders_order_stage_check
  check (order_stage = any (array[
    'requested','quoted','payment_reported','payment_confirmed','delivery_wait',
    'delivery_blocked','delivered','overdue','cancelled'
  ]::text[]));

alter table public.community_plan_codes
  add column if not exists assigned_to_order uuid references public.community_membership_orders(id) on delete set null,
  add column if not exists assigned_to_user uuid references auth.users(id) on delete set null,
  add column if not exists assigned_at timestamptz;

create unique index if not exists community_plan_codes_assigned_order_uidx
  on public.community_plan_codes(assigned_to_order)
  where assigned_to_order is not null;
create index if not exists community_membership_due_delivery_idx
  on public.community_membership_orders(delivery_due_at)
  where order_stage in ('delivery_wait','delivery_blocked');

create or replace function public.community_membership_claim_code(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.community_membership_orders%rowtype;
  v_code public.community_plan_codes%rowtype;
  v_ciphertext text;
  v_iv text;
begin
  select * into v_order
  from public.community_membership_orders
  where id=p_order_id
  for update;

  if not found or v_order.order_stage not in ('delivery_wait','delivery_blocked')
     or v_order.delivery_due_at is null or v_order.delivery_due_at>now() then
    raise exception 'INVALID_ORDER_STAGE';
  end if;

  select c.* into v_code
  from public.community_plan_codes c
  join public.community_plan_code_vault v on v.community_plan_code_id=c.id
  where c.assigned_to_order=p_order_id
    and c.assigned_to_user=v_order.requester_user_id
    and c.active=true and c.redeemed_at is null
  limit 1
  for update of c;

  if not found then
    select c.* into v_code
    from public.community_plan_codes c
    join public.community_plan_code_vault v on v.community_plan_code_id=c.id
    where c.plan_id=v_order.plan_id
      and c.active=true
      and c.redeemed_at is null
      and (c.expires_at is null or c.expires_at>now())
      and c.assigned_to_order is null
    order by c.created_at asc
    limit 1
    for update of c skip locked;

    if not found then
      raise exception 'NO_MATCHING_COMMUNITY_CODE';
    end if;

    update public.community_plan_codes
    set assigned_to_order=p_order_id,
        assigned_to_user=v_order.requester_user_id,
        assigned_at=now()
    where id=v_code.id
    returning * into v_code;
  end if;

  select ciphertext,iv into v_ciphertext,v_iv
  from public.community_plan_code_vault
  where community_plan_code_id=v_code.id;

  if v_ciphertext is null or v_iv is null then
    raise exception 'CODE_VAULT_ENTRY_MISSING';
  end if;

  return jsonb_build_object(
    'community_plan_code_id',v_code.id,
    'ciphertext',v_ciphertext,
    'iv',v_iv
  );
end;
$function$;

revoke all on function public.community_membership_claim_code(uuid) from public,anon,authenticated;
grant execute on function public.community_membership_claim_code(uuid) to service_role;

create or replace function public.community_membership_mark_code_delivered(p_order_id uuid,p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.community_membership_orders%rowtype;
  v_code public.community_plan_codes%rowtype;
begin
  select * into v_order
  from public.community_membership_orders
  where id=p_order_id
  for update;

  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.order_stage='delivered' and v_order.delivered_at is not null then
    return true;
  end if;
  if v_order.order_stage not in ('delivery_wait','delivery_blocked')
     or v_order.delivery_due_at is null or v_order.delivery_due_at>now() then
    raise exception 'INVALID_ORDER_STAGE';
  end if;

  select * into v_code
  from public.community_plan_codes
  where assigned_to_order=p_order_id
    and assigned_to_user=v_order.requester_user_id
    and code_hash=encode(extensions.digest(upper(trim(p_code)),'sha256'),'hex')
    and active=true and redeemed_at is null
  for update;

  if not found then raise exception 'CODE_NOT_ASSIGNED_TO_ORDER'; end if;

  insert into public.community_membership_messages(order_id,sender_user_id,body)
  select p_order_id,v_order.official_user_id,'کد وریفای عضویت شما: ' || upper(trim(p_code))
  where not exists (
    select 1 from public.community_membership_messages
    where order_id=p_order_id and body like 'کد وریفای عضویت شما:%'
  );

  update public.community_membership_orders
  set order_stage='delivered',
      delivered_at=now(),
      reminder_sent_at=now(),
      updated_at=now()
  where id=p_order_id;

  return true;
end;
$function$;

revoke all on function public.community_membership_mark_code_delivered(uuid,text) from public,anon,authenticated;
grant execute on function public.community_membership_mark_code_delivered(uuid,text) to service_role;

-- A reserved membership code can only be redeemed by the account it was assigned to.
create or replace function public.community_redeem_plan_code(p_code text)
returns table(plan_id text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
 v_code public.community_plan_codes%rowtype;
 v_months integer;
 v_days integer;
 v_price bigint;
 v_expiry timestamptz;
 v_starts_at timestamptz;
 v_user uuid := (select auth.uid());
 v_state public.community_membership_state%rowtype;
 v_subscription_id uuid;
begin
 if v_user is null then raise exception 'Authentication required.' using errcode='42501'; end if;
 if p_code is null or length(trim(p_code))<8 or length(trim(p_code))>80 then raise exception 'Invalid activation code.' using errcode='22023'; end if;
 select c.* into v_code from public.community_plan_codes c
 where c.code_hash=encode(extensions.digest(upper(trim(p_code)),'sha256'),'hex')
  and c.active=true and c.redeemed_at is null
  and (c.expires_at is null or c.expires_at>now())
  and (c.assigned_to_user is null or c.assigned_to_user=v_user)
 for update;
 if not found then raise exception 'Invalid or already used activation code.' using errcode='22023'; end if;
 select p.duration_months,p.duration_days,p.price_toman into v_months,v_days,v_price
 from public.community_subscription_plans p where p.id=v_code.plan_id and p.active=true;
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
end;
$function$;

revoke all on function public.community_redeem_plan_code(text) from public,anon;
grant execute on function public.community_redeem_plan_code(text) to authenticated;

-- Create a database-held worker credential and validate it from the Edge Function.
do $block$
begin
  if not exists (select 1 from vault.secrets where name='langblue_subscription_worker_secret') then
    perform vault.create_secret(encode(gen_random_bytes(32),'hex'),
      'langblue_subscription_worker_secret',
      'Private credential used only by the scheduled LangBlue subscription worker.',
      null);
  end if;
end;
$block$;

create or replace function public.langblue_validate_subscription_worker_secret(p_secret text)
returns boolean
language sql
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from vault.decrypted_secrets
    where name='langblue_subscription_worker_secret'
      and decrypted_secret=p_secret
      and p_secret is not null
      and length(p_secret)>=32
  );
$function$;

revoke all on function public.langblue_validate_subscription_worker_secret(text) from public,anon,authenticated;
grant execute on function public.langblue_validate_subscription_worker_secret(text) to service_role;

-- Keep the database worker from falsely marking membership orders delivered without a code.
create or replace function public.langblue_subscription_due_worker()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  r record;
  v_checked integer := 0;
  v_assigned integer := 0;
  v_blocked integer := 0;
  v_purged integer := 0;
begin
  perform public.subscription_order_rollover_waitlist();
  for r in
    select id,order_stage,delivery_attempts
    from public.subscription_requests
    where auto_delivery_enabled is true
      and auto_delivery_due_at<=now()
      and activation_code_ref is null
      and order_stage in ('delivery_wait','delivery_blocked')
    order by auto_delivery_due_at asc
    limit 30
    for update skip locked
  loop
    v_checked:=v_checked+1;
    update public.subscription_requests
    set last_delivery_attempt_at=now(),
        delivery_attempts=coalesce(r.delivery_attempts,0)+1,
        updated_at=now()
    where id=r.id;
    begin
      perform public.subscription_order_claim_code(r.id,null,true);
      v_assigned:=v_assigned+1;
    exception when others then
      update public.subscription_requests
      set order_stage='delivery_blocked',
          last_delivery_error=sqlerrm,
          last_delivery_attempt_at=now(),
          updated_at=now()
      where id=r.id and activation_code_ref is null;
      v_blocked:=v_blocked+1;
    end;
  end loop;
  -- Preserve the existing 14-day private-thread retention policy without
  -- ever advancing a membership order to delivered based on elapsed time.
  with stale as (
    select o.id
    from public.community_membership_orders o
    left join lateral (
      select max(m.created_at) as last_message_at
      from public.community_membership_messages m
      where m.order_id=o.id
    ) msg on true
    where o.order_stage='delivered'
      and o.conversation_closed_at is null
      and o.delivered_at is not null
      and greatest(o.delivered_at, coalesce(msg.last_message_at,o.delivered_at)) <= now() - interval '14 days'
    order by o.delivered_at asc
    limit 100
    for update of o skip locked
  ),
  closed as (
    update public.community_membership_orders o
    set conversation_closed_at=now(), updated_at=now()
    from stale s
    where o.id=s.id and o.conversation_closed_at is null
    returning o.id
  ),
  deleted as (
    delete from public.community_membership_messages m
    using closed c
    where m.order_id=c.id
    returning m.id
  )
  select count(distinct c.id) into v_purged from closed c;

  return jsonb_build_object(
    'ok',true,
    'checked',v_checked,
    'assigned',v_assigned,
    'stock_blocked',v_blocked,
    'membership_conversations_purged',v_purged
  );
end;
$function$;

-- Run the Edge Function every minute, even when no admin page is open.
select cron.alter_job(
  11,
  command => $cron$
    select net.http_post(
      'https://ocxeyponzzcvlrvwndji.supabase.co/functions/v1/langblue-subscription-orders',
      '{"action":"process_due"}'::jsonb,
      '{}'::jsonb,
      jsonb_build_object(
        'Content-Type','application/json',
        'x-langblue-worker-secret',
        (select decrypted_secret from vault.decrypted_secrets where name='langblue_subscription_worker_secret')
      ),
      10000
    );
  $cron$
);
