-- Age-banded peer discovery and adult-only, mutual-consent dating.
-- Age bands are system-controlled. No self-declared birthday or browser value grants access.

alter table public.community_profiles
  add column if not exists discovery_age_band text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.community_profiles'::regclass
      and conname='community_profiles_discovery_age_band_check'
  ) then
    alter table public.community_profiles
      add constraint community_profiles_discovery_age_band_check
      check (discovery_age_band is null or discovery_age_band in ('under_17','17','18_plus'));
  end if;
end $$;

create or replace function public.community_protect_discovery_age_band()
returns trigger language plpgsql set search_path=''
as $$
begin
  if auth.uid() is not null
     and current_user not in ('postgres','service_role')
     and not public.is_community_moderator() then
    if tg_op='INSERT' then
      new.discovery_age_band:=null;
    else
      new.discovery_age_band:=old.discovery_age_band;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists community_protect_discovery_age_band on public.community_profiles;
create trigger community_protect_discovery_age_band
before insert or update on public.community_profiles
for each row execute function public.community_protect_discovery_age_band();

create or replace function public.community_my_discovery_access()
returns table(verified_age_band text,can_discover_friends boolean,can_date boolean,verification_status text)
language sql stable security definer set search_path=''
as $$
  select cp.discovery_age_band,
    (
      cp.discovery_age_band in ('17','18_plus')
      and cp.age_verified_at is not null
      and ((cp.discovery_age_band='17' and cp.age_gate_status='minor')
        or (cp.discovery_age_band='18_plus' and cp.age_gate_status='adult_verified'))
    ),
    (cp.discovery_age_band='18_plus' and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null),
    case
      when cp.age_verified_at is null or cp.discovery_age_band is null then 'unverified'
      when cp.discovery_age_band='under_17' then 'under_17'
      when cp.discovery_age_band='17' and cp.age_gate_status='minor' then 'verified_17'
      when cp.discovery_age_band='18_plus' and cp.age_gate_status='adult_verified' then 'adult_verified'
      else 'unverified'
    end
  from public.community_profiles cp where cp.id=(select auth.uid());
$$;
revoke all on function public.community_my_discovery_access() from public,anon;
grant execute on function public.community_my_discovery_access() to authenticated;

create or replace function public.community_friend_discovery_candidates(p_query text default null,p_limit integer default 5)
returns table(user_id uuid,username text,display_name text,interests text[],shared_interests text[],mutual_follow_count integer)
language plpgsql stable security definer set search_path=''
as $$
declare
  viewer uuid := (select auth.uid());
  viewer_band text;
  viewer_gate text;
  viewer_verified_at timestamptz;
  viewer_interests text[];
  query_text text := nullif(left(trim(coalesce(p_query,'')),24),'');
begin
  if viewer is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  select cp.discovery_age_band,cp.age_gate_status,cp.age_verified_at,cp.interests
    into viewer_band,viewer_gate,viewer_verified_at,viewer_interests
  from public.community_profiles cp where cp.id=viewer;
  if viewer_verified_at is null or not (
    (viewer_band='17' and viewer_gate='minor')
    or (viewer_band='18_plus' and viewer_gate='adult_verified')
  ) then return; end if;

  return query
  select cp.id,cp.username,cp.display_name,cp.interests,
    array(
      select distinct u.interest
      from unnest(coalesce(viewer_interests,'{}'::text[])) as u(interest)
      where u.interest=any(coalesce(cp.interests,'{}'::text[]))
    ),
    (select count(*)::integer
      from public.community_follows f1
      join public.community_follows f2 on f2.follower_id=f1.followed_id
      where f1.follower_id=viewer and f2.followed_id=cp.id)
  from public.community_profiles cp
  where cp.id<>viewer
    and cp.profile_visibility='public'
    and cp.discovery_age_band=viewer_band
    and cp.age_verified_at is not null
    and ((viewer_band='17' and cp.age_gate_status='minor')
      or (viewer_band='18_plus' and cp.age_gate_status='adult_verified'))
    and (query_text is null or cp.username ilike '%'||query_text||'%')
    and not exists(select 1 from public.community_blocks b
      where (b.blocker_id=viewer and b.blocked_id=cp.id)
         or (b.blocker_id=cp.id and b.blocked_id=viewer))
    and not exists(select 1 from public.community_follows f
      where f.follower_id=viewer and f.followed_id=cp.id)
  order by cardinality(array(
    select distinct u.interest
    from unnest(coalesce(viewer_interests,'{}'::text[])) as u(interest)
    where u.interest=any(coalesce(cp.interests,'{}'::text[]))
  )) desc, 6 desc, cp.created_at desc
  limit greatest(1,least(coalesce(p_limit,5),30));
end;
$$;
revoke all on function public.community_friend_discovery_candidates(text,integer) from public,anon;
grant execute on function public.community_friend_discovery_candidates(text,integer) to authenticated;

create table if not exists public.community_dating_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_dating_preferences_enabled_idx
  on public.community_dating_preferences(enabled) where enabled=true;

create table if not exists public.community_dating_likes (
  liker_id uuid not null references auth.users(id) on delete cascade,
  liked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(liker_id,liked_id),
  constraint community_dating_likes_not_self check(liker_id<>liked_id)
);
create index if not exists community_dating_likes_reverse_idx
  on public.community_dating_likes(liked_id,liker_id);

alter table public.community_dating_preferences enable row level security;
alter table public.community_dating_likes enable row level security;
revoke all on public.community_dating_preferences from anon,authenticated;
revoke all on public.community_dating_likes from anon,authenticated;

create or replace function public.community_dating_my_status()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.community_dating_preferences dp
    join public.community_profiles cp on cp.id=dp.user_id
    where dp.user_id=(select auth.uid()) and dp.enabled
      and cp.discovery_age_band='18_plus'
      and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null
  );
$$;
revoke all on function public.community_dating_my_status() from public,anon;
grant execute on function public.community_dating_my_status() to authenticated;

create or replace function public.community_dating_set_enabled(p_enabled boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare viewer uuid := (select auth.uid());
begin
  if viewer is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  if p_enabled is not true then
    delete from public.community_dating_preferences where user_id=viewer;
    delete from public.community_dating_likes where liker_id=viewer or liked_id=viewer;
    return false;
  end if;
  if not exists(select 1 from public.community_profiles cp
    where cp.id=viewer and cp.discovery_age_band='18_plus'
      and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null) then
    raise exception 'Verified adults only.' using errcode='42501';
  end if;
  insert into public.community_dating_preferences(user_id,enabled) values(viewer,true)
  on conflict(user_id) do update set enabled=true,updated_at=now();
  return true;
end;
$$;
revoke all on function public.community_dating_set_enabled(boolean) from public,anon;
grant execute on function public.community_dating_set_enabled(boolean) to authenticated;

create or replace function public.community_dating_discover(p_limit integer default 12)
returns table(user_id uuid,username text,display_name text,bio text,interests text[],shared_interests text[])
language plpgsql stable security definer set search_path=''
as $$
declare
  viewer uuid := (select auth.uid());
  viewer_interests text[];
begin
  if viewer is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  if not exists(select 1 from public.community_profiles cp
    join public.community_dating_preferences dp on dp.user_id=cp.id and dp.enabled
    where cp.id=viewer and cp.discovery_age_band='18_plus'
      and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null) then return; end if;
  select cp.interests into viewer_interests from public.community_profiles cp where cp.id=viewer;
  return query
  select cp.id,cp.username,cp.display_name,cp.bio,cp.interests,
    array(select distinct u.interest
      from unnest(coalesce(viewer_interests,'{}'::text[])) as u(interest)
      where u.interest=any(coalesce(cp.interests,'{}'::text[])))
  from public.community_profiles cp
  join public.community_dating_preferences dp on dp.user_id=cp.id and dp.enabled
  where cp.id<>viewer and cp.profile_visibility='public'
    and cp.discovery_age_band='18_plus'
    and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null
    and not exists(select 1 from public.community_dating_likes l where l.liker_id=viewer and l.liked_id=cp.id)
    and not exists(select 1 from public.community_blocks b
      where (b.blocker_id=viewer and b.blocked_id=cp.id)
         or (b.blocker_id=cp.id and b.blocked_id=viewer))
  order by cardinality(array(select distinct u.interest
      from unnest(coalesce(viewer_interests,'{}'::text[])) as u(interest)
      where u.interest=any(coalesce(cp.interests,'{}'::text[])))) desc,cp.created_at desc
  limit greatest(1,least(coalesce(p_limit,12),30));
end;
$$;
revoke all on function public.community_dating_discover(integer) from public,anon;
grant execute on function public.community_dating_discover(integer) to authenticated;

create or replace function public.community_dating_like(p_target_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
declare viewer uuid := (select auth.uid());
begin
  if viewer is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  if p_target_id is null or p_target_id=viewer then raise exception 'Invalid target.' using errcode='22023'; end if;
  if not exists(select 1 from public.community_profiles cp
    join public.community_dating_preferences dp on dp.user_id=cp.id and dp.enabled
    where cp.id=viewer and cp.discovery_age_band='18_plus'
      and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null)
    or not exists(select 1 from public.community_profiles cp
    join public.community_dating_preferences dp on dp.user_id=cp.id and dp.enabled
    where cp.id=p_target_id and cp.discovery_age_band='18_plus'
      and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null
      and cp.profile_visibility='public') then
    raise exception 'Both members must be verified adults with active opt-in profiles.' using errcode='42501';
  end if;
  if exists(select 1 from public.community_blocks b
    where (b.blocker_id=viewer and b.blocked_id=p_target_id)
       or (b.blocker_id=p_target_id and b.blocked_id=viewer)) then
    raise exception 'This interaction is unavailable.' using errcode='42501';
  end if;
  insert into public.community_dating_likes(liker_id,liked_id)
  values(viewer,p_target_id) on conflict(liker_id,liked_id) do nothing;
  return exists(select 1 from public.community_dating_likes l
    where l.liker_id=p_target_id and l.liked_id=viewer);
end;
$$;
revoke all on function public.community_dating_like(uuid) from public,anon;
grant execute on function public.community_dating_like(uuid) to authenticated;

create or replace function public.community_dating_unlike(p_target_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
declare viewer uuid := (select auth.uid());
begin
  if viewer is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  delete from public.community_dating_likes where liker_id=viewer and liked_id=p_target_id;
  return found;
end;
$$;
revoke all on function public.community_dating_unlike(uuid) from public,anon;
grant execute on function public.community_dating_unlike(uuid) to authenticated;

create or replace function public.community_dating_matches()
returns table(user_id uuid,username text,display_name text,bio text,interests text[],matched_at timestamptz)
language sql stable security definer set search_path=''
as $$
  select target.id,target.username,target.display_name,target.bio,target.interests,
    greatest(mine.created_at,theirs.created_at)
  from public.community_dating_likes mine
  join public.community_dating_likes theirs
    on theirs.liker_id=mine.liked_id and theirs.liked_id=mine.liker_id
  join public.community_profiles target on target.id=mine.liked_id
  join public.community_profiles viewer on viewer.id=mine.liker_id
  join public.community_dating_preferences mine_pref on mine_pref.user_id=mine.liker_id and mine_pref.enabled
  join public.community_dating_preferences target_pref on target_pref.user_id=mine.liked_id and target_pref.enabled
  where mine.liker_id=(select auth.uid())
    and viewer.discovery_age_band='18_plus' and viewer.age_gate_status='adult_verified' and viewer.age_verified_at is not null
    and target.discovery_age_band='18_plus' and target.age_gate_status='adult_verified' and target.age_verified_at is not null
    and target.profile_visibility='public'
    and not exists(select 1 from public.community_blocks b
      where (b.blocker_id=mine.liker_id and b.blocked_id=mine.liked_id)
         or (b.blocker_id=mine.liked_id and b.blocked_id=mine.liker_id))
  order by greatest(mine.created_at,theirs.created_at) desc;
$$;
revoke all on function public.community_dating_matches() from public,anon;
grant execute on function public.community_dating_matches() to authenticated;

comment on column public.community_profiles.discovery_age_band is
  'Server-controlled verified age cohort: under_17, 17, or 18_plus. Never set from user metadata or client input.';
comment on table public.community_dating_preferences is
  'Private opt-in state for verified-adult dating discovery. Accessible only through guarded RPCs.';
comment on table public.community_dating_likes is
  'Private adult-only dating likes. A match is visible only after reciprocal likes.';
