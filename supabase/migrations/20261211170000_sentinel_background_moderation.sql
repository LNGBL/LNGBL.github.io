-- Sentinel descriptive labels and durable background scan queue.
-- This migration never removes content or changes account access.

create schema if not exists community_private;
revoke all on schema community_private from public, anon, authenticated, service_role;

alter table public.community_posts
  add column if not exists sentinel_status text not null default 'queued'
    check (sentinel_status in ('queued','clear','flagged','review')),
  add column if not exists sentinel_categories text[] not null default '{}',
  add column if not exists sentinel_confidence numeric(5,4),
  add column if not exists sentinel_checked_at timestamptz,
  add column if not exists sentinel_model_version text;

alter table public.community_post_comments
  add column if not exists sentinel_status text not null default 'queued'
    check (sentinel_status in ('queued','clear','flagged','review')),
  add column if not exists sentinel_categories text[] not null default '{}',
  add column if not exists sentinel_confidence numeric(5,4),
  add column if not exists sentinel_checked_at timestamptz,
  add column if not exists sentinel_model_version text;

comment on column public.community_posts.sentinel_status is
  'Descriptive Sentinel scan state; does not affect publication or account access.';
comment on column public.community_posts.sentinel_categories is
  'Content-only labels: religious_hate, gender_based_hostility, abusive_language.';
comment on column public.community_post_comments.sentinel_status is
  'Descriptive Sentinel scan state; does not affect publication or account access.';
comment on column public.community_post_comments.sentinel_categories is
  'Content-only labels: religious_hate, gender_based_hostility, abusive_language.';

revoke update (sentinel_status, sentinel_categories, sentinel_confidence, sentinel_checked_at, sentinel_model_version)
  on public.community_posts from anon, authenticated;
revoke update (sentinel_status, sentinel_categories, sentinel_confidence, sentinel_checked_at, sentinel_model_version)
  on public.community_post_comments from anon, authenticated;

create table if not exists community_private.sentinel_jobs (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('post','comment')),
  target_id uuid not null,
  status text not null default 'queued' check (status in ('queued','processing','completed','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (target_type, target_id)
);
create index if not exists sentinel_jobs_ready_idx
  on community_private.sentinel_jobs (available_at, id) where status = 'queued';
revoke all on table community_private.sentinel_jobs from public, anon, authenticated, service_role;

create or replace function community_private.enqueue_sentinel_content()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare target_kind text := tg_argv[0];
begin
  insert into community_private.sentinel_jobs
    (target_type, target_id, status, attempts, available_at, locked_at, last_error, updated_at)
  values (target_kind, new.id, 'queued', 0, now(), null, null, now())
  on conflict (target_type, target_id) do update
    set status='queued', attempts=0, available_at=now(), locked_at=null,
        last_error=null, updated_at=now();

  if target_kind = 'post' then
    update public.community_posts set sentinel_status='queued' where id=new.id;
  elsif target_kind = 'comment' then
    update public.community_post_comments set sentinel_status='queued' where id=new.id;
  end if;
  return new;
end;
$$;
revoke all on function community_private.enqueue_sentinel_content() from public, anon, authenticated, service_role;

drop trigger if exists community_posts_enqueue_sentinel on public.community_posts;
create trigger community_posts_enqueue_sentinel
after insert or update of body, language on public.community_posts
for each row execute function community_private.enqueue_sentinel_content('post');

drop trigger if exists community_comments_enqueue_sentinel on public.community_post_comments;
create trigger community_comments_enqueue_sentinel
after insert or update of body on public.community_post_comments
for each row execute function community_private.enqueue_sentinel_content('comment');

-- Historical content is enqueued in bounded batches by worker.py --backfill.
