-- Private birthday setting: month/day only, with a one-time self-service setter.
create or replace function public.community_get_own_birthday()
returns table(birth_month smallint,birth_day smallint)
language sql stable security definer set search_path=''
as $$
  select cp.birth_month,cp.birth_day
  from public.community_profiles cp
  where cp.id=(select auth.uid());
$$;
revoke all on function public.community_get_own_birthday() from public,anon;
grant execute on function public.community_get_own_birthday() to authenticated;

create or replace function public.community_set_own_birthday(p_month smallint,p_day smallint)
returns boolean language plpgsql security definer set search_path=''
as $$
declare existing_month smallint; existing_day smallint; max_day integer;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  if p_month is null or p_day is null or p_month not between 1 and 12 then
    raise exception 'Enter a valid birthday month and day.' using errcode='22023';
  end if;
  max_day:=case p_month when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end;
  if p_day<1 or p_day>max_day then raise exception 'Enter a valid birthday day.' using errcode='22023'; end if;
  select cp.birth_month,cp.birth_day into existing_month,existing_day
    from public.community_profiles cp where cp.id=(select auth.uid()) for update;
  if not found then raise exception 'Complete your community profile first.' using errcode='P0002'; end if;
  if existing_month is not null or existing_day is not null then
    raise exception 'Birthday has already been saved. Contact support if it needs correction.' using errcode='P0001';
  end if;
  update public.community_profiles set birth_month=p_month,birth_day=p_day where id=(select auth.uid());
  return true;
end;
$$;
revoke all on function public.community_set_own_birthday(smallint,smallint) from public,anon;
grant execute on function public.community_set_own_birthday(smallint,smallint) to authenticated;
