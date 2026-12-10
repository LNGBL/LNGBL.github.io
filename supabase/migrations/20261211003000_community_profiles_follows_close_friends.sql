-- LangBlue social profile and relationships.
alter table public.community_profiles
  add column if not exists interests text[] not null default '{}',
  add column if not exists spotify_track_url text;

alter table public.community_profiles
  drop constraint if exists community_profiles_interests_check,
  add constraint community_profiles_interests_check
    check (cardinality(interests) <= 12 and array_position(interests, null) is null),
  drop constraint if exists community_profiles_spotify_track_url_check,
  add constraint community_profiles_spotify_track_url_check
    check (spotify_track_url is null or spotify_track_url ~ '^https://open\.spotify\.com/track/[A-Za-z0-9]+([?].*)?$');

create table if not exists public.community_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followed_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create index if not exists community_follows_followed_idx
  on public.community_follows (followed_id, created_at desc);

create table if not exists public.community_close_friends (
  owner_id uuid not null references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, friend_id),
  check (owner_id <> friend_id)
);
create index if not exists community_close_friends_friend_idx
  on public.community_close_friends (friend_id);

alter table public.community_follows enable row level security;
alter table public.community_close_friends enable row level security;

grant select on public.community_follows to anon, authenticated;
grant insert (follower_id, followed_id), delete on public.community_follows to authenticated;
grant select, insert, delete on public.community_close_friends to authenticated;
grant insert (id, username, display_name, bio, interests, spotify_track_url) on public.community_profiles to authenticated;
grant update (username, display_name, bio, interests, spotify_track_url) on public.community_profiles to authenticated;

drop policy if exists "community follows are public" on public.community_follows;
create policy "community follows are public"
on public.community_follows for select to anon, authenticated
using (true);
drop policy if exists "users follow from their own account" on public.community_follows;
create policy "users follow from their own account"
on public.community_follows for insert to authenticated
with check (
  follower_id = (select auth.uid())
  and exists (select 1 from public.community_profiles p where p.id = followed_id)
);
drop policy if exists "users unfollow from their own account" on public.community_follows;
create policy "users unfollow from their own account"
on public.community_follows for delete to authenticated
using (follower_id = (select auth.uid()));

drop policy if exists "close friends list is private to its owner" on public.community_close_friends;
create policy "close friends list is private to its owner"
on public.community_close_friends for select to authenticated
using (owner_id = (select auth.uid()));
drop policy if exists "users manage their own close friends" on public.community_close_friends;
create policy "users manage their own close friends"
on public.community_close_friends for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and exists (select 1 from public.community_profiles p where p.id = friend_id)
);
drop policy if exists "users remove their own close friends" on public.community_close_friends;
create policy "users remove their own close friends"
on public.community_close_friends for delete to authenticated
using (owner_id = (select auth.uid()));

-- Trust the server-managed platform_admins registry and signed app_metadata.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, anon;
create or replace function private.is_community_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select auth.jwt()->'app_metadata'->>'role') in ('owner', 'admin', 'moderator'), false)
    or exists (
      select 1
      from public.platform_admins pa
      where pa.user_id = (select auth.uid())
        and pa.role in ('owner', 'admin', 'moderator')
    );
$$;
revoke all on function private.is_community_moderator() from public, anon, authenticated;
grant execute on function private.is_community_moderator() to authenticated, anon;

create or replace function public.is_community_moderator()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.is_community_moderator();
$$;
revoke all on function public.is_community_moderator() from public, anon;
grant execute on function public.is_community_moderator() to authenticated, anon;

drop policy if exists "published posts and own posts are readable" on public.community_posts;
create policy "published posts and own posts are readable"
on public.community_posts for select to anon, authenticated
using (
  status = 'published'
  or author_id = (select auth.uid())
  or (select public.is_community_moderator())
);
drop policy if exists "moderators update post status" on public.community_posts;
create policy "moderators update post status"
on public.community_posts for update to authenticated
using ((select public.is_community_moderator()))
with check ((select public.is_community_moderator()));

drop policy if exists "reporters read own reports and moderators review all" on public.community_reports;
create policy "reporters read own reports and moderators review all"
on public.community_reports for select to authenticated
using (
  reporter_id = (select auth.uid())
  or (select public.is_community_moderator())
);
drop policy if exists "moderators update report status" on public.community_reports;
create policy "moderators update report status"
on public.community_reports for update to authenticated
using ((select public.is_community_moderator()))
with check ((select public.is_community_moderator()));
