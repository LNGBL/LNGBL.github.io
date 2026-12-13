-- LangBlue platform guardian, maintenance state and author-owned post deletion.
create table if not exists public.platform_maintenance_state (
  singleton boolean primary key default true check (singleton),
  mode text not null default 'open' check (mode in ('open','scheduled','emergency')),
  starts_at timestamptz,
  ends_at timestamptz,
  reason_fa text not null default 'لانگ‌بلو برای بررسی سلامت و نگهداری کوتاه‌مدت در دسترس نیست.',
  reason_en text not null default 'LangBlue is temporarily unavailable for scheduled maintenance and health checks.',
  last_check_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
insert into public.platform_maintenance_state(singleton,mode)
values (true,'open') on conflict (singleton) do nothing;
alter table public.platform_maintenance_state enable row level security;
revoke all on public.platform_maintenance_state from anon, authenticated;
grant select on public.platform_maintenance_state to anon, authenticated;
drop policy if exists "public can read maintenance state" on public.platform_maintenance_state;
create policy "public can read maintenance state"
  on public.platform_maintenance_state for select to anon, authenticated using (true);

create table if not exists public.community_media_orphan_candidates (
  bucket_id text not null,
  storage_path text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  eligible_after timestamptz not null default (now() + interval '24 hours'),
  status text not null default 'pending' check (status in ('pending','deleted','missing','failed')),
  deleted_at timestamptz,
  last_error text,
  primary key(bucket_id,storage_path)
);
alter table public.community_media_orphan_candidates enable row level security;
revoke all on public.community_media_orphan_candidates from anon, authenticated;

create table if not exists public.platform_guardian_runs (
  id bigint generated always as identity primary key,
  phase text not null,
  status text not null check (status in ('healthy','degraded','maintenance','failed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  summary jsonb not null default '{}'::jsonb,
  error text
);
alter table public.platform_guardian_runs enable row level security;
revoke all on public.platform_guardian_runs from anon, authenticated;

-- Authors can remove their own published posts without breaking quote references.
-- The removed row remains as a tombstone; its media metadata is detached for later
-- 24-hour orphan verification and safe Storage cleanup.
alter table public.community_posts add column if not exists deleted_at timestamptz;
drop policy if exists "authors delete own posts" on public.community_posts;
drop policy if exists "authors remove own posts" on public.community_posts;
create policy "authors remove own posts"
  on public.community_posts for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()) and status = 'removed');

create or replace function public.community_detach_media_after_post_removal()
returns trigger language plpgsql security definer set search_path = ''
as $post_removal$
begin
  if old.status <> 'removed' and new.status = 'removed' then
    new.deleted_at := coalesce(new.deleted_at, now());
    delete from public.community_post_media where post_id = new.id;
  end if;
  return new;
end;
$post_removal$;
drop trigger if exists community_posts_detach_media_after_removal on public.community_posts;
create trigger community_posts_detach_media_after_removal
before update of status on public.community_posts
for each row execute function public.community_detach_media_after_post_removal();

-- Enforce read-only maintenance mode at the database boundary, not only in the UI.
create or replace function public.platform_assert_writes_allowed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  state_mode text;
begin
  select mode into state_mode
  from public.platform_maintenance_state
  where singleton = true;

  if state_mode in ('scheduled','emergency') then
    raise exception 'LangBlue is in maintenance mode. Please try again after the displayed countdown.'
      using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.platform_assert_writes_allowed() from public, anon, authenticated;

do $$
declare
  target_table text;
begin
  foreach target_table in array array[
    'community_posts',
    'community_post_comments',
    'community_post_reposts',
    'community_post_likes',
    'community_post_bookmarks',
    'community_post_reactions',
    'community_post_media',
    'community_profile_media'
  ] loop
    if to_regclass('public.' || target_table) is not null then
      execute format('drop trigger if exists platform_maintenance_guard on public.%I', target_table);
      execute format(
        'create trigger platform_maintenance_guard before insert or update or delete on public.%I for each row execute function public.platform_assert_writes_allowed()',
        target_table
      );
    end if;
  end loop;
end;
$$;

-- Private, aggregate-only database pressure metrics for the guardian.
create or replace function public.platform_guardian_db_metrics()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'active_connections',
      (select count(*) from pg_catalog.pg_stat_activity where datname = current_database()),
    'max_connections',
      current_setting('max_connections')::integer,
    'transactions_committed',
      (select xact_commit from pg_catalog.pg_stat_database where datname = current_database()),
    'transactions_rolled_back',
      (select xact_rollback from pg_catalog.pg_stat_database where datname = current_database()),
    'deadlocks',
      (select deadlocks from pg_catalog.pg_stat_database where datname = current_database())
  );
$$;
revoke all on function public.platform_guardian_db_metrics() from public, anon, authenticated;
grant execute on function public.platform_guardian_db_metrics() to service_role;

-- Quote reposts may only reference a currently published post visible to the author.
create or replace function public.community_assert_quote_target_visible()
returns trigger
language plpgsql
security definer
set search_path = ''
as $quote_guard$
begin
  if new.repost_of_id is not null and not exists (
    select 1 from public.community_posts p
    where p.id = new.repost_of_id
      and p.status = 'published'
      and (not p.is_adult_content or (select public.community_can_view_adult_content()))
  ) then
    raise exception 'The original post is not available for quoting.'
      using errcode = '23503';
  end if;
  return new;
end;
$quote_guard$;
revoke all on function public.community_assert_quote_target_visible() from public, anon, authenticated;
drop trigger if exists community_posts_quote_target_guard on public.community_posts;
create trigger community_posts_quote_target_guard
before insert on public.community_posts
for each row execute function public.community_assert_quote_target_visible();
