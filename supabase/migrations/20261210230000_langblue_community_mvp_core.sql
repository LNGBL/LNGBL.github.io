-- LangBlue community MVP: additive schema only. Legacy learning tables and users are untouched.
create table if not exists public.community_policy_acceptances (
  user_id uuid not null references auth.users(id) on delete cascade,
  policy_version text not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, policy_version)
);

create table if not exists public.community_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  public_id text not null unique default ('LB-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  username text not null check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  bio text not null default '' check (char_length(bio) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists community_profiles_username_ci_uq on public.community_profiles (lower(username));

create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1200),
  language text not null check (language in ('en', 'fa')),
  status text not null default 'pending' check (status in ('pending', 'published', 'rejected', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_posts_feed_idx on public.community_posts (created_at desc) where status = 'published';
create index if not exists community_posts_author_idx on public.community_posts (author_id, created_at desc);

create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.community_posts(id) on delete cascade,
  reason text not null check (reason in ('political', 'harassment', 'spam', 'privacy', 'other')),
  details text not null default '' check (char_length(details) <= 500),
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'dismissed', 'actioned')),
  created_at timestamptz not null default now(),
  unique (reporter_id, post_id)
);
create index if not exists community_reports_queue_idx on public.community_reports (created_at asc) where status = 'pending';

create table if not exists public.community_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

alter table public.community_policy_acceptances enable row level security;
alter table public.community_profiles enable row level security;
alter table public.community_posts enable row level security;
alter table public.community_reports enable row level security;
alter table public.community_blocks enable row level security;

grant select, insert on public.community_policy_acceptances to authenticated;
grant select on public.community_profiles to anon, authenticated;
grant insert (id, username, display_name, bio) on public.community_profiles to authenticated;
grant update (username, display_name, bio) on public.community_profiles to authenticated;
grant select on public.community_posts to anon, authenticated;
grant insert (author_id, body, language) on public.community_posts to authenticated;
grant delete on public.community_posts to authenticated;
grant update (status) on public.community_posts to authenticated;
grant select, insert on public.community_reports to authenticated;
grant update (status) on public.community_reports to authenticated;
grant select, insert, delete on public.community_blocks to authenticated;

create policy "users read own policy acceptance"
on public.community_policy_acceptances for select to authenticated
using ((select auth.uid()) = user_id);
create policy "users accept current policy"
on public.community_policy_acceptances for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "profiles are public"
on public.community_profiles for select to anon, authenticated
using (true);
create policy "users create own profile after accepting policy"
on public.community_profiles for insert to authenticated
with check (
  (select auth.uid()) = id
  and exists (
    select 1 from public.community_policy_acceptances a
    where a.user_id = (select auth.uid()) and a.policy_version = '2026-12-10'
  )
);
create policy "users update own profile"
on public.community_profiles for update to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create policy "published posts and own posts are readable"
on public.community_posts for select to anon, authenticated
using (
  status = 'published'
  or author_id = (select auth.uid())
  or (auth.jwt()->'app_metadata'->>'role') in ('admin', 'moderator')
);
create policy "accepted users submit pending posts"
on public.community_posts for insert to authenticated
with check (
  author_id = (select auth.uid())
  and status = 'pending'
  and exists (select 1 from public.community_profiles p where p.id = (select auth.uid()))
  and exists (
    select 1 from public.community_policy_acceptances a
    where a.user_id = (select auth.uid()) and a.policy_version = '2026-12-10'
  )
);
create policy "moderators update post status"
on public.community_posts for update to authenticated
using ((auth.jwt()->'app_metadata'->>'role') in ('admin', 'moderator'))
with check ((auth.jwt()->'app_metadata'->>'role') in ('admin', 'moderator'));
create policy "authors delete own posts"
on public.community_posts for delete to authenticated
using (author_id = (select auth.uid()) and status = 'pending');

create policy "reporters read own reports and moderators review all"
on public.community_reports for select to authenticated
using (
  reporter_id = (select auth.uid())
  or (auth.jwt()->'app_metadata'->>'role') in ('admin', 'moderator')
);
create policy "accepted users report published posts"
on public.community_reports for insert to authenticated
with check (
  reporter_id = (select auth.uid())
  and exists (
    select 1 from public.community_posts p
    where p.id = post_id and p.status = 'published'
  )
);
create policy "moderators update report status"
on public.community_reports for update to authenticated
using ((auth.jwt()->'app_metadata'->>'role') in ('admin', 'moderator'))
with check ((auth.jwt()->'app_metadata'->>'role') in ('admin', 'moderator'));

create policy "users read their own block list"
on public.community_blocks for select to authenticated
using (blocker_id = (select auth.uid()));
create policy "users block others"
on public.community_blocks for insert to authenticated
with check (blocker_id = (select auth.uid()));
create policy "users unblock"
on public.community_blocks for delete to authenticated
using (blocker_id = (select auth.uid()));

create or replace function public.community_enforce_post_rate_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  recent_count integer;
  daily_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.author_id::text, 0));
  select count(*) into recent_count
  from public.community_posts p
  where p.author_id = new.author_id
    and p.created_at > now() - interval '10 minutes';
  select count(*) into daily_count
  from public.community_posts p
  where p.author_id = new.author_id
    and p.created_at > now() - interval '24 hours';
  if recent_count >= 3 then
    raise exception 'Posting limit reached. Try again later.' using errcode = 'P0001';
  end if;
  if daily_count >= 15 then
    raise exception 'Daily posting limit reached.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.community_enforce_post_rate_limit() from public, anon, authenticated;
drop trigger if exists community_posts_rate_limit on public.community_posts;
create trigger community_posts_rate_limit
before insert on public.community_posts
for each row execute function public.community_enforce_post_rate_limit();

create or replace function public.community_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.community_touch_updated_at() from public, anon, authenticated;
drop trigger if exists community_profiles_touch_updated_at on public.community_profiles;
create trigger community_profiles_touch_updated_at before update on public.community_profiles
for each row execute function public.community_touch_updated_at();
drop trigger if exists community_posts_touch_updated_at on public.community_posts;
create trigger community_posts_touch_updated_at before update on public.community_posts
for each row execute function public.community_touch_updated_at();
