-- LangBlue Community v2 foundations.
-- Additive schema only: existing accounts, posts, profiles and learning data are preserved.

create table if not exists public.community_platform_settings (
  singleton boolean primary key default true check (singleton),
  blue_badge_threshold bigint not null default 100000 check (blue_badge_threshold > 0),
  blue_badge_slots integer not null default 3 check (blue_badge_slots > 0),
  blue_badge_awarded integer not null default 0 check (blue_badge_awarded >= 0),
  blue_badge_next_threshold bigint not null default 100000 check (blue_badge_next_threshold > 0),
  updated_at timestamptz not null default now()
);
insert into public.community_platform_settings(singleton) values(true) on conflict(singleton) do nothing;
alter table public.community_platform_settings enable row level security;
revoke all on public.community_platform_settings from anon, authenticated;

alter table public.community_profiles
  add column if not exists account_type text not null default 'learner'
    check (account_type in ('teacher','learner')),
  add column if not exists learning_language text,
  add column if not exists learning_level text,
  add column if not exists birth_month smallint,
  add column if not exists birth_day smallint,
  add column if not exists timezone text not null default 'UTC',
  add column if not exists age_gate_status text not null default 'unverified'
    check (age_gate_status in ('unverified','minor','adult_verified')),
  add column if not exists age_verified_at timestamptz,
  add column if not exists blue_verified boolean not null default false,
  add column if not exists gold_verified boolean not null default false,
  add column if not exists avatar_path text,
  add column if not exists profile_media_count smallint not null default 0 check (profile_media_count between 0 and 3);
alter table public.community_profiles
  add constraint community_profiles_birth_month_check
    check (birth_month is null or birth_month between 1 and 12),
  add constraint community_profiles_birth_day_check
    check (birth_day is null or birth_day between 1 and 31),
  add constraint community_profiles_learning_level_check
    check (learning_level is null or learning_level in ('A1','A2','B1','B2','C1','C2')),
  add constraint community_profiles_learning_language_check
    check (learning_language is null or learning_language in ('en','de','fa','ar','ja','ru','es','fr'));

-- Users may edit ordinary profile fields, never verification or platform-issued badges.
create or replace function public.community_protect_profile_system_fields()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_community_moderator() then
    if tg_op = 'INSERT' then
      new.age_gate_status := 'unverified';
      new.age_verified_at := null;
      new.blue_verified := false;
      new.gold_verified := false;
    else
      new.age_gate_status := old.age_gate_status;
      new.age_verified_at := old.age_verified_at;
      new.blue_verified := old.blue_verified;
      new.gold_verified := old.gold_verified;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists community_profiles_protect_system_fields on public.community_profiles;
create trigger community_profiles_protect_system_fields
before insert or update on public.community_profiles
for each row execute function public.community_protect_profile_system_fields();

-- Official LangBlue-owned accounts receive a gold badge. No user can self-assign it.
update public.community_profiles
set gold_verified = true
where lower(username) in ('langblue','power');

create table if not exists public.community_profile_media (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  media_type text not null check (media_type in ('image','gif')),
  sort_order smallint not null default 0 check (sort_order between 0 and 2),
  created_at timestamptz not null default now()
);
create index if not exists community_profile_media_user_idx
  on public.community_profile_media(user_id,sort_order);
alter table public.community_profile_media enable row level security;
grant select,insert,delete on public.community_profile_media to authenticated;
create policy "profile media is public" on public.community_profile_media
  for select to anon,authenticated using(true);
create policy "members add their own profile media" on public.community_profile_media
  for insert to authenticated with check(user_id=(select auth.uid()));
create policy "members remove their own profile media" on public.community_profile_media
  for delete to authenticated using(user_id=(select auth.uid()));

create or replace function public.community_limit_profile_media()
returns trigger language plpgsql set search_path = ''
as $$
declare current_count integer;
begin
  if tg_op = 'INSERT' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 2));
    select count(*) into current_count from public.community_profile_media where user_id=new.user_id;
    if current_count >= 3 then
      raise exception 'A profile can contain at most three media items.' using errcode='23514';
    end if;
    return new;
  end if;
  return old;
end;
$$;
drop trigger if exists community_profile_media_limit on public.community_profile_media;
create trigger community_profile_media_limit
before insert on public.community_profile_media
for each row execute function public.community_limit_profile_media();

alter table public.community_posts
  add column if not exists link_url text,
  add column if not exists content_warning text,
  add column if not exists is_adult_content boolean not null default false,
  add column if not exists repost_of_id uuid references public.community_posts(id) on delete cascade,
  add column if not exists hashtags text[] not null default '{}';
alter table public.community_posts drop constraint if exists community_posts_body_check;
alter table public.community_posts
  add constraint community_posts_body_check
  check (char_length(btrim(body)) between 1 and 30000),
  add constraint community_posts_link_url_check
  check (link_url is null or link_url ~ '^https://');

-- Subscription catalogue and hashed, one-use activation codes. Plaintext PX codes are never stored.
create table if not exists public.community_subscription_plans (
  id text primary key,
  label text not null,
  duration_months smallint not null check(duration_months in (3,6,12)),
  price_irt bigint not null check(price_irt > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.community_subscription_plans(id,label,duration_months,price_irt) values
 ('community_3m','Community 3 months',3,450000),
 ('community_6m','Community 6 months',6,650000),
 ('community_12m','Community 12 months',12,1320000)
on conflict(id) do update set label=excluded.label,duration_months=excluded.duration_months,price_irt=excluded.price_irt;
create table if not exists public.community_plan_codes (
  id uuid primary key default gen_random_uuid(),
  plan_id text not null references public.community_subscription_plans(id),
  code_hash text not null unique,
  active boolean not null default true,
  expires_at timestamptz,
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.community_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null references public.community_subscription_plans(id),
  status text not null default 'active' check(status in ('active','expired','revoked')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists community_subscriptions_user_active_idx
  on public.community_subscriptions(user_id,expires_at desc) where status='active';
alter table public.community_subscription_plans enable row level security;
alter table public.community_plan_codes enable row level security;
alter table public.community_subscriptions enable row level security;
grant select on public.community_subscription_plans to anon,authenticated;
grant select on public.community_subscriptions to authenticated;
create policy "active community plans are public" on public.community_subscription_plans
  for select to anon,authenticated using(active);
create policy "members read their own community subscriptions" on public.community_subscriptions
  for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.community_plan_codes from anon,authenticated;

create or replace function public.community_redeem_plan_code(p_code text)
returns table(plan_id text,expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare
  v_code public.community_plan_codes%rowtype;
  v_months integer;
  v_expiry timestamptz;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
  if p_code is null or length(trim(p_code)) < 8 or length(trim(p_code)) > 80 then
    raise exception 'Invalid activation code.' using errcode='22023';
  end if;
  select * into v_code
  from public.community_plan_codes
  where code_hash=encode(extensions.digest(upper(trim(p_code)),'sha256'),'hex')
    and active=true and redeemed_at is null
    and (expires_at is null or expires_at > now())
  for update;
  if not found then raise exception 'Invalid or already used activation code.' using errcode='22023'; end if;
  select duration_months into v_months from public.community_subscription_plans
    where id=v_code.plan_id and active=true;
  if v_months is null then raise exception 'Plan is not available.' using errcode='22023'; end if;
  select greatest(coalesce(max(s.expires_at),now()),now()) into v_expiry
  from public.community_subscriptions s
  where s.user_id=(select auth.uid()) and s.status='active';
  v_expiry := v_expiry + make_interval(months=>v_months);
  update public.community_plan_codes set redeemed_by=(select auth.uid()),redeemed_at=now() where id=v_code.id;
  insert into public.community_subscriptions(user_id,plan_id,expires_at)
    values((select auth.uid()),v_code.plan_id,v_expiry);
  return query select v_code.plan_id,v_expiry;
end;
$$;
revoke all on function public.community_redeem_plan_code(text) from public,anon;
grant execute on function public.community_redeem_plan_code(text) to authenticated;

-- A post may have at most 1,200 words on the free tier; the paid tier raises the ceiling to 5,000.
create or replace function public.community_enforce_word_entitlement()
returns trigger language plpgsql set search_path = ''
as $$
declare word_count integer; paid boolean;
begin
  word_count := coalesce(array_length(regexp_split_to_array(trim(new.body), E'\\s+'),1),0);
  select exists(
    select 1 from public.community_subscriptions s
    where s.user_id=new.author_id and s.status='active' and s.expires_at>now()
  ) into paid;
  if word_count > (case when paid then 5000 else 1200 end) then
    raise exception 'Your current plan allows up to % words per post.',
      case when paid then 5000 else 1200 end using errcode='P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists community_posts_word_entitlement on public.community_posts;
create trigger community_posts_word_entitlement
before insert or update of body on public.community_posts
for each row execute function public.community_enforce_word_entitlement();

create table if not exists public.community_post_bookmarks (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);
create index if not exists community_post_bookmarks_user_idx
  on public.community_post_bookmarks(user_id,created_at desc);
alter table public.community_post_bookmarks enable row level security;
grant select,insert,delete on public.community_post_bookmarks to authenticated;
create policy "members read their own bookmarks" on public.community_post_bookmarks
  for select to authenticated using(user_id=(select auth.uid()));
create policy "members bookmark published posts" on public.community_post_bookmarks
  for insert to authenticated with check(
    user_id=(select auth.uid()) and exists(
      select 1 from public.community_posts p where p.id=post_id and p.status='published'
        and (not p.is_adult_content or exists(select 1 from public.community_profiles cp
          where cp.id=(select auth.uid()) and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null))
    )
  );
create policy "members remove their own bookmarks" on public.community_post_bookmarks
  for delete to authenticated using(user_id=(select auth.uid()));

create or replace function public.community_enforce_bookmark_entitlement()
returns trigger language plpgsql set search_path = ''
as $$
declare saved_count integer; paid boolean;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 3));
  select count(*) into saved_count from public.community_post_bookmarks where user_id=new.user_id;
  select exists(select 1 from public.community_subscriptions s where s.user_id=new.user_id and s.status='active' and s.expires_at>now()) into paid;
  if saved_count >= (case when paid then 10000 else 100 end) then
    raise exception 'Your current plan allows up to % bookmarks.',case when paid then 10000 else 100 end using errcode='P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists community_bookmarks_entitlement on public.community_post_bookmarks;
create trigger community_bookmarks_entitlement before insert on public.community_post_bookmarks
for each row execute function public.community_enforce_bookmark_entitlement();

create table if not exists public.community_post_reposts (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);
alter table public.community_post_reposts enable row level security;
grant select,insert,delete on public.community_post_reposts to authenticated;
create policy "reposts are publicly visible" on public.community_post_reposts for select to anon,authenticated using(true);
create policy "members repost published posts" on public.community_post_reposts for insert to authenticated
with check(user_id=(select auth.uid()) and exists(select 1 from public.community_posts p where p.id=post_id and p.status='published' and p.author_id<>(select auth.uid())));
create policy "members undo their reposts" on public.community_post_reposts for delete to authenticated using(user_id=(select auth.uid()));

create table if not exists public.community_post_views (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  view_day date not null default (now() at time zone 'UTC')::date,
  created_at timestamptz not null default now(),
  primary key(post_id,viewer_id,view_day)
);
create index if not exists community_post_views_post_idx on public.community_post_views(post_id,view_day);
alter table public.community_post_views enable row level security;
revoke all on public.community_post_views from anon,authenticated;

create or replace function public.community_record_post_view(p_post_id uuid)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare total bigint;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  insert into public.community_post_views(post_id,viewer_id)
  select p.id,(select auth.uid()) from public.community_posts p
  where p.id=p_post_id and p.status='published'
    and (not p.is_adult_content or exists(select 1 from public.community_profiles cp
      where cp.id=(select auth.uid()) and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null))
  on conflict do nothing;
  select count(*) into total from public.community_post_views where post_id=p_post_id;
  return coalesce(total,0);
end;
$$;
revoke all on function public.community_record_post_view(uuid) from public,anon;
grant execute on function public.community_record_post_view(uuid) to authenticated;

create table if not exists public.community_polls (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null unique references public.community_posts(id) on delete cascade,
  question text not null check(char_length(btrim(question)) between 1 and 240),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.community_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.community_polls(id) on delete cascade,
  option_text text not null check(char_length(btrim(option_text)) between 1 and 100),
  sort_order smallint not null check(sort_order between 0 and 5),
  unique(poll_id,sort_order)
);
create table if not exists public.community_poll_votes (
  poll_id uuid not null references public.community_polls(id) on delete cascade,
  option_id uuid not null references public.community_poll_options(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(poll_id,user_id)
);
alter table public.community_polls enable row level security;
alter table public.community_poll_options enable row level security;
alter table public.community_poll_votes enable row level security;
grant select,insert,delete on public.community_polls,public.community_poll_options,public.community_poll_votes to authenticated;
create policy "published polls are readable" on public.community_polls for select to anon,authenticated
using(exists(select 1 from public.community_posts p where p.id=post_id and p.status='published'));
create policy "poll options are readable" on public.community_poll_options for select to anon,authenticated using(true);
create policy "members read their own poll votes" on public.community_poll_votes for select to authenticated using(user_id=(select auth.uid()));
create policy "members vote once in a poll" on public.community_poll_votes for insert to authenticated
with check(user_id=(select auth.uid()) and exists(
  select 1 from public.community_polls p join public.community_posts post on post.id=p.post_id
  where p.id=poll_id and post.status='published' and (p.expires_at is null or p.expires_at>now())
));
create policy "members change their own poll vote" on public.community_poll_votes for delete to authenticated using(user_id=(select auth.uid()));

create table if not exists public.community_hashtags (
  id bigint generated by default as identity primary key,
  tag text not null unique check(tag ~ '^[a-z0-9_]{1,50}$'),
  created_at timestamptz not null default now()
);
create table if not exists public.community_post_hashtags (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  hashtag_id bigint not null references public.community_hashtags(id) on delete cascade,
  primary key(post_id,hashtag_id)
);
create index if not exists community_hashtags_tag_idx on public.community_hashtags(tag);
alter table public.community_hashtags enable row level security;
alter table public.community_post_hashtags enable row level security;
grant select on public.community_hashtags,public.community_post_hashtags to anon,authenticated;
create policy "hashtags are searchable" on public.community_hashtags for select to anon,authenticated using(true);
create policy "published post hashtags are readable" on public.community_post_hashtags for select to anon,authenticated
using(exists(select 1 from public.community_posts p where p.id=post_id and p.status='published'));

-- Temporary post media records expire five hours after upload. Storage-object deletion
-- is handled by the scheduled cleanup worker added in the media-delivery deployment.
create table if not exists public.community_post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  media_type text not null check(media_type in ('image','slideshow')),
  expires_at timestamptz not null default (now()+interval '5 hours'),
  created_at timestamptz not null default now()
);
create index if not exists community_post_media_expiry_idx on public.community_post_media(expires_at);
alter table public.community_post_media enable row level security;
grant select,insert,delete on public.community_post_media to authenticated;
create policy "members read active media on visible posts" on public.community_post_media for select to authenticated
using(expires_at>now() and exists(select 1 from public.community_posts p where p.id=post_id and p.status='published'
  and (not p.is_adult_content or exists(select 1 from public.community_profiles cp where cp.id=(select auth.uid())
    and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null))));
create policy "members attach media to their own posts" on public.community_post_media for insert to authenticated
with check(owner_id=(select auth.uid()) and exists(select 1 from public.community_posts p where p.id=post_id and p.author_id=(select auth.uid())));

-- Hashtags are normalized and synchronized across posts by a trigger.
create or replace function public.community_sync_post_hashtags()
returns trigger language plpgsql set search_path = ''
as $$
declare tag_value text; tag_id bigint;
begin
  delete from public.community_post_hashtags where post_id=new.id;
  foreach tag_value in array coalesce(new.hashtags,'{}'::text[]) loop
    tag_value := lower(regexp_replace(trim(tag_value),'^#',''));
    if tag_value ~ '^[a-z0-9_]{1,50}$' then
      insert into public.community_hashtags(tag) values(tag_value)
      on conflict(tag) do update set tag=excluded.tag returning id into tag_id;
      insert into public.community_post_hashtags(post_id,hashtag_id) values(new.id,tag_id)
      on conflict do nothing;
    end if;
  end loop;
  return new;
end;
$$;
drop trigger if exists community_posts_sync_hashtags on public.community_posts;
create trigger community_posts_sync_hashtags after insert or update of hashtags on public.community_posts
for each row execute function public.community_sync_post_hashtags();

-- Five hours of measured active community use trigger a five-hour cooldown.
create table if not exists public.community_focus_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active_seconds integer not null default 0 check(active_seconds between 0 and 18000),
  window_started_at timestamptz not null default now(),
  cooldown_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.community_focus_state enable row level security;
revoke all on public.community_focus_state from anon,authenticated;
create or replace function public.community_record_active_seconds(p_seconds integer)
returns table(active_seconds integer,cooldown_until timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare state public.community_focus_state%rowtype;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  if p_seconds is null or p_seconds<1 or p_seconds>60 then raise exception 'Invalid activity interval.' using errcode='22023'; end if;
  insert into public.community_focus_state(user_id) values((select auth.uid())) on conflict(user_id) do nothing;
  select * into state from public.community_focus_state where user_id=(select auth.uid()) for update;
  if state.cooldown_until is not null and state.cooldown_until>now() then
    return query select state.active_seconds,state.cooldown_until; return;
  end if;
  if state.cooldown_until is not null and state.cooldown_until<=now() then
    update public.community_focus_state set active_seconds=0,window_started_at=now(),cooldown_until=null where user_id=(select auth.uid());
    state.active_seconds:=0;
  end if;
  state.active_seconds:=least(18000,state.active_seconds+p_seconds);
  if state.active_seconds>=18000 then
    state.cooldown_until:=now()+interval '5 hours';
  end if;
  update public.community_focus_state set active_seconds=state.active_seconds,cooldown_until=state.cooldown_until,updated_at=now()
    where user_id=(select auth.uid());
  return query select state.active_seconds,state.cooldown_until;
end;
$$;
revoke all on function public.community_record_active_seconds(integer) from public,anon;
grant execute on function public.community_record_active_seconds(integer) to authenticated;

-- Birthday rewards: two distinct birthday likes per member per rolling 24 hours, +2 tokens each.
create table if not exists public.community_birthday_reward_claims (
  id bigint generated by default as identity primary key,
  liker_id uuid not null references auth.users(id) on delete cascade,
  birthday_user_id uuid not null references auth.users(id) on delete cascade,
  birthday_date date not null,
  created_at timestamptz not null default now(),
  unique(liker_id,birthday_user_id,birthday_date)
);
alter table public.community_birthday_reward_claims enable row level security;
revoke all on public.community_birthday_reward_claims from anon,authenticated;
create or replace function public.community_award_birthday_like_tokens()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare author_id uuid; birthday_month integer; birthday_day integer; zone text; today_local date; claims integer;
begin
  select p.author_id into author_id from public.community_posts p where p.id=new.post_id and p.status='published';
  if author_id is null or author_id=new.user_id then return new; end if;
  select cp.birth_month,cp.birth_day,cp.timezone into birthday_month,birthday_day,zone
    from public.community_profiles cp where cp.id=author_id;
  if birthday_month is null or birthday_day is null then return new; end if;
  today_local := (now() at time zone coalesce(zone,'UTC'))::date;
  if birthday_month<>extract(month from today_local)::integer or birthday_day<>extract(day from today_local)::integer then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text,4));
  select count(*) into claims from public.community_birthday_reward_claims
    where liker_id=new.user_id and created_at>now()-interval '24 hours';
  if claims>=2 then return new; end if;
  insert into public.community_birthday_reward_claims(liker_id,birthday_user_id,birthday_date)
    values(new.user_id,author_id,today_local) on conflict do nothing;
  if found then
    update public.leaderboard set tokens=tokens+2,updated_at=now() where user_id=new.user_id;
  end if;
  return new;
end;
$$;
drop trigger if exists community_birthday_reward_after_like on public.community_post_likes;
create trigger community_birthday_reward_after_like after insert on public.community_post_likes
for each row execute function public.community_award_birthday_like_tokens();

-- Age-gated posts are invisible to unverified and under-18 members, including via direct API.
drop policy if exists "published posts and own posts are readable" on public.community_posts;
create policy "published posts and own posts are readable"
on public.community_posts for select to anon,authenticated
using (
  (status='published' or author_id=(select auth.uid()) or (select public.is_community_moderator()))
  and (
    not is_adult_content
    or (select auth.uid()) is not null and exists(
      select 1 from public.community_profiles cp
      where cp.id=(select auth.uid()) and cp.age_gate_status='adult_verified' and cp.age_verified_at is not null
    )
    or (select public.is_community_moderator())
  )
);

-- The author profile's birthday and age-verification metadata are never public via ordinary column access.
-- Applications must request only public profile columns and fetch birthday fields for the owner only.
