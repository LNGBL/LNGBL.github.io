alter table public.community_membership_orders
  add column if not exists conversation_closed_at timestamptz;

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
  v_auto_confirmed integer := 0;
  v_purged integer := 0;
begin
  perform public.subscription_order_rollover_waitlist();

  for r in
    select id, order_stage, delivery_attempts
    from public.subscription_requests
    where auto_delivery_enabled is true
      and auto_delivery_due_at <= now()
      and activation_code_ref is null
      and order_stage in ('delivery_wait','delivery_blocked')
    order by auto_delivery_due_at asc
    limit 30
    for update skip locked
  loop
    v_checked := v_checked + 1;
    update public.subscription_requests
    set last_delivery_attempt_at=now(),
        delivery_attempts=coalesce(r.delivery_attempts,0)+1,
        updated_at=now()
    where id=r.id;

    begin
      perform public.subscription_order_claim_code(r.id, null, true);
      v_assigned := v_assigned + 1;
    exception when others then
      update public.subscription_requests
      set order_stage='delivery_blocked',
          last_delivery_error=sqlerrm,
          last_delivery_attempt_at=now(),
          updated_at=now()
      where id=r.id and activation_code_ref is null;
      v_blocked := v_blocked + 1;
    end;
  end loop;

  with due_memberships as (
    update public.community_membership_orders
    set order_stage='delivered',
        delivered_at=now(),
        updated_at=now(),
        reminder_sent_at=now()
    where order_stage='delivery_wait'
      and delivery_due_at <= now()
    returning id, official_user_id
  ),
  completion_messages as (
    insert into public.community_membership_messages(order_id,sender_user_id,body)
    select id, official_user_id,
      'تأیید خودکار LangBlue: مهلت ۱۰ ساعته به پایان رسید و درخواست شما به‌صورت خودکار تأیید شد.'
    from due_memberships
    returning order_id
  )
  select count(*) into v_auto_confirmed from completion_messages;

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
    'membership_auto_confirmed',v_auto_confirmed,
    'membership_conversations_purged',v_purged
  );
end;
$function$;

select cron.alter_job(11, schedule => '* * * * *');
