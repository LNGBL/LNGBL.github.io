create or replace function public.community_redeem_plan_code(p_code text)
returns table(plan_id text,expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare
 v_code public.community_plan_codes%rowtype;
 v_months integer;
 v_days integer;
 v_price bigint;
 v_expiry timestamptz;
 v_starts_at timestamptz;
 v_user uuid:=(select auth.uid());
 v_state public.community_membership_state%rowtype;
 v_subscription_id uuid;
begin
 if v_user is null then raise exception 'Authentication required.' using errcode='42501'; end if;
 if p_code is null or length(trim(p_code))<8 or length(trim(p_code))>80 then raise exception 'Invalid activation code.' using errcode='22023'; end if;
 select c.* into v_code from public.community_plan_codes c
 where c.code_hash=encode(extensions.digest(upper(trim(p_code)),'sha256'),'hex')
  and c.active=true and c.redeemed_at is null and (c.expires_at is null or c.expires_at>now())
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
end; $$;
