-- Atomic Telegram Stars payment recording and entitlement activation.
alter table public.langblue_international_orders
  add column if not exists provider_payment_charge_id text;

create unique index if not exists lbi_provider_payment_charge_uidx
  on public.langblue_international_orders(provider_payment_charge_id)
  where provider_payment_charge_id is not null;

create or replace function public.langblue_record_international_payment(
  p_order_id text, p_telegram_user_id bigint, p_currency text,
  p_total_amount integer, p_charge_id text, p_code_hash text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_order public.langblue_international_orders%rowtype;
begin
  if coalesce(p_charge_id, '') = '' or coalesce(p_code_hash, '') !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'INVALID_PAYMENT');
  end if;
  select * into v_order from public.langblue_international_orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'ORDER_NOT_FOUND'); end if;
  if v_order.status = 'paid' and v_order.telegram_payment_charge_id = p_charge_id
     and v_order.activation_code_hash = p_code_hash then
    return jsonb_build_object('ok', true, 'already_processed', true, 'order_id', v_order.id);
  end if;
  if v_order.status <> 'pending' or v_order.expires_at <= now()
     or v_order.telegram_user_id is distinct from p_telegram_user_id
     or v_order.phone_verified is not true or v_order.final_stars <> p_total_amount
     or p_currency <> 'XTR' then
    return jsonb_build_object('ok', false, 'error', 'PAYMENT_VALIDATION_FAILED');
  end if;
  update public.langblue_international_orders set status='paid',
    telegram_payment_charge_id=p_charge_id, activation_code_hash=p_code_hash, paid_at=now()
  where id=p_order_id;
  return jsonb_build_object('ok', true, 'already_processed', false, 'order_id', p_order_id);
end;
$$;

create or replace function public.langblue_redeem_international_order(
  p_account_id uuid, p_code_hash text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.langblue_international_orders%rowtype;
  v_plan_id text;
  v_plan public.plans%rowtype;
  v_products text[];
  v_subscription public.subscriptions%rowtype;
begin
  select * into v_order from public.langblue_international_orders where user_id=p_account_id and activation_code_hash=p_code_hash and status='paid' order by created_at desc limit 1 for update;
  if not found or v_order.user_id is distinct from p_account_id
     or v_order.status <> 'paid' or v_order.activation_code_hash is distinct from p_code_hash then
    return jsonb_build_object('ok', false, 'error', 'INVALID_OR_USED_CODE');
  end if;
  v_plan_id := case v_order.plan_id
    when '21d' then 'irt_21d' when '3m' then 'irt_3m'
    when '6m' then 'irt_6m' when '12m' then 'irt_12m' else null end;
  if v_plan_id is null then return jsonb_build_object('ok', false, 'error', 'INVALID_PLAN'); end if;
  select * into v_plan from public.plans where id=v_plan_id and active=true;
  if not found or v_plan.days <> v_order.duration_days then
    return jsonb_build_object('ok', false, 'error', 'PLAN_UNAVAILABLE');
  end if;
  select coalesce(array_agg(p.id order by p.id), '{}'::text[]) into v_products
  from public.products p where p.active=true;
  if coalesce(cardinality(v_products),0)=0 then
    return jsonb_build_object('ok', false, 'error', 'NO_ACTIVE_PRODUCTS');
  end if;
  insert into public.subscriptions(user_id,plan_id,product_ids,activation_code_id,status,starts_at,expires_at)
  values(p_account_id,v_plan.id,v_products,null,'active',now(),
    case when coalesce(v_plan.months,0)>0 then now()+make_interval(months=>v_plan.months)
    else now()+(v_plan.days*interval '1 day') end)
  returning * into v_subscription;
  update public.langblue_international_orders set status='redeemed',redeemed_at=now()
  where id=p_order_id and status='paid';
  return jsonb_build_object('ok',true,'order_id',v_order.id,'account_id',p_account_id,
    'plan_id',v_order.plan_id,'subscription',jsonb_build_object(
      'id',v_subscription.id,'plan_id',v_subscription.plan_id,
      'product_ids',to_jsonb(v_subscription.product_ids),'status',v_subscription.status,
      'starts_at',v_subscription.starts_at,'expires_at',v_subscription.expires_at));
end;
$$;

revoke all on function public.langblue_record_international_payment(text,bigint,text,integer,text,text) from public, anon, authenticated;
revoke all on function public.langblue_redeem_international_order(uuid,text) from public, anon, authenticated;
grant execute on function public.langblue_record_international_payment(text,bigint,text,integer,text,text) to service_role;
grant execute on function public.langblue_redeem_international_order(text,uuid,text) to service_role;
