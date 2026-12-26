-- Reuse LangBlue's existing activation-code inventory and redemption pipeline.
alter table public.langblue_international_orders
  add column if not exists activation_code_id bigint
  references public.activation_codes(id) on delete set null;

create or replace function public.langblue_record_international_payment(
  p_order_id text,
  p_telegram_user_id bigint,
  p_currency text,
  p_total_amount integer,
  p_charge_id text,
  p_code_hash text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.langblue_international_orders%rowtype;
  v_plan_id text;
  v_plan public.plans%rowtype;
  v_products text[];
  v_activation_code_id bigint;
begin
  if coalesce(p_charge_id, '') = ''
     or coalesce(p_code_hash, '') !~ '^[0-9a-f]{64}$'
     or p_currency is distinct from 'XTR' then
    return jsonb_build_object('ok', false, 'error', 'INVALID_PAYMENT');
  end if;

  select * into v_order
  from public.langblue_international_orders
  where id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'ORDER_NOT_FOUND');
  end if;

  if v_order.status = 'paid'
     and v_order.telegram_payment_charge_id = p_charge_id
     and v_order.activation_code_hash = p_code_hash
     and v_order.activation_code_id is not null then
    return jsonb_build_object(
      'ok', true,
      'already_processed', true,
      'order_id', v_order.id,
      'activation_code_id', v_order.activation_code_id
    );
  end if;

  if v_order.status <> 'pending'
     or v_order.expires_at <= now()
     or v_order.telegram_user_id is distinct from p_telegram_user_id
     or v_order.phone_verified is not true
     or v_order.final_stars is distinct from p_total_amount then
    return jsonb_build_object('ok', false, 'error', 'PAYMENT_VALIDATION_FAILED');
  end if;

  if exists (select 1 from public.activation_codes where code_hash = p_code_hash) then
    return jsonb_build_object('ok', false, 'error', 'ACTIVATION_CODE_COLLISION');
  end if;

  v_plan_id := case v_order.plan_id
    when '21d' then 'irt_21d'
    when '3m' then 'irt_3m'
    when '6m' then 'irt_6m'
    when '12m' then 'irt_12m'
    else null
  end;

  if v_plan_id is null then
    return jsonb_build_object('ok', false, 'error', 'INVALID_PLAN');
  end if;

  select * into v_plan
  from public.plans
  where id = v_plan_id and active = true;

  if not found or v_plan.days <> v_order.duration_days then
    return jsonb_build_object('ok', false, 'error', 'PLAN_UNAVAILABLE');
  end if;

  select coalesce(array_agg(p.id order by p.id), '{}'::text[])
  into v_products
  from public.products p
  where p.active = true;

  if coalesce(cardinality(v_products), 0) = 0 then
    return jsonb_build_object('ok', false, 'error', 'NO_ACTIVE_PRODUCTS');
  end if;

  insert into public.activation_codes(
    code_hash, plan_id, product_ids, max_uses, uses, active, order_reserved
  )
  values(
    p_code_hash, v_plan.id, v_products, 1, 0, true, false
  )
  returning id into v_activation_code_id;

  update public.langblue_international_orders
  set status = 'paid',
      telegram_payment_charge_id = p_charge_id,
      activation_code_hash = p_code_hash,
      activation_code_id = v_activation_code_id,
      paid_at = now()
  where id = p_order_id;

  return jsonb_build_object(
    'ok', true,
    'already_processed', false,
    'order_id', p_order_id,
    'activation_code_id', v_activation_code_id
  );
end;
$$;

revoke all on function public.langblue_record_international_payment(text,bigint,text,integer,text,text)
  from public, anon, authenticated;
grant execute on function public.langblue_record_international_payment(text,bigint,text,integer,text,text)
  to service_role;

drop function if exists public.langblue_redeem_international_order(uuid,text);
drop function if exists public.langblue_redeem_international_order(text,uuid,text);
