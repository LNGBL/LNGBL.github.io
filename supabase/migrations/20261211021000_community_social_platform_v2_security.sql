-- Community v2 security and interaction completion.
-- This migration narrows private profile access and adds comments, badge automation and safe feed ranking.

-- Keep birthday and age-verification details private. Public profile fields are explicitly allow-listed.
revoke select on table public.community_profiles from anon,authenticated;
grant select (
  id,public_id,username,display_name,bio,created_at,updated_at,interests,spotify_track_url,
  account_type,learning_language,learning_level,blue_verified,gold_verified,avatar_path,profile_media_count
) on public.community_profiles to anon,authenticated;

create or replace function public.community_can_view_adult_content()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.community_profiles cp
    where cp.id=(select auth.uid())
      and cp.age_gate_status='adult_verified'
      and cp.age_verified_at is not null
  );
$$;
revoke all on function public.community_can_view_adult_content() from public,anon;
grant execute on function public.community_can_view_adult_content() to authenticated;

create or replace function public.community_is_birthday_today()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.community_profiles cp
    where cp.id=(select auth.uid())
      and cp.birth_month=extract(month from (now() at time zone coalesce(cp.timezone,'UTC')))::integer
      and cp.birth_day=extract(day from (now() at time zone coalesce(cp.timezone,'UTC')))::integer
  );
$$;
revoke all on function public.community_is_birthday_today() from public,anon;
grant execute on function public.community_is_birthday_today() to authenticated;

-- Keep the system-owned media count accurate.
create or replace function public.community_sync_profile_media_count()
returns trigger language plpgsql security definer set search_path=''
as $$
declare target_user uuid;
begin
  target_user:=case when tg_op='DELETE' then old.user_id else new.user_id end;
  update public.community_profiles cp
    set profile_media_count=(select count(*)::smallint from public.community_profile_media m where m.user_id=target_user)
    where cp.id=target_user;
  return case when tg_op='DELETE' then old else new end;
end;
$$;
drop trigger if exists community_profile_media_count_sync on public.community_profile_media;
create trigger community_profile_media_count_sync
after insert or delete on public.community_profile_media
for each row execute function public.community_sync_profile_media_count();

-- Award the first three blue badges at 10,000 followers; then raise the threshold to 100,000.
create or replace function public.community_assign_blue_badge_after_follow()
returns trigger language plpgsql security definer set search_path=''
as $$
declare settings public.community_platform_settings%rowtype; follower_total bigint;
begin
  select * into settings from public.community_platform_settings where singleton=true for update;
  if not found then return new; end if;
  if exists(select 1 from public.community_profiles cp where cp.id=new.followed_id and cp.blue_verified) then
    return new;
  end if;
  select count(*) into follower_total from public.community_follows f where f.followed_id=new.followed_id;
  if settings.blue_badge_awarded < settings.blue_badge_slots then
    if follower_total >= settings.blue_badge_threshold then
      update public.community_profiles set blue_verified=true where id=new.followed_id;
      update public.community_platform_settings
        set blue_badge_awarded=blue_badge_awarded+1,
            blue_badge_threshold=case when blue_badge_awarded+1>=blue_badge_slots
              then blue_badge_next_threshold else blue_badge_threshold end,
            updated_at=now()
        where singleton=true;
    end if;
  elsif follower_total >= settings.blue_badge_threshold then
    update public.community_profiles set blue_verified=true where id=new.followed_id;
  end if;
  return new;
end;
$$;
drop trigger if exists community_follow_assign_blue_badge on public.community_follows;
create trigger community_follow_assign_blue_badge
after insert on public.community_follows
for each row execute function public.community_assign_blue_badge_after_follow();

-- Adult-only visibility uses a privileged helper so private age fields do not need public column grants.
drop policy if exists "published posts and own posts are readable" on public.community_posts;
create policy "published posts and own posts are readable"
on public.community_posts for select to anon,authenticated
using (
  (status='published' or author_id=(select auth.uid()) or (select public.is_community_moderator()))
  and (not is_adult_content or (select public.community_can_view_adult_content()) or (select public.is_community_moderator()))
);
drop policy if exists "accepted users publish their own posts" on public.community_posts;
create policy "accepted users publish their own posts"
on public.community_posts for insert to authenticated
with check (
  author_id=(select auth.uid())
  and status='published'
  and (not is_adult_content or (select public.community_can_view_adult_content()))
  and exists(select 1 from public.community_profiles p where p.id=(select auth.uid()))
  and exists(select 1 from public.community_policy_acceptances a
    where a.user_id=(select auth.uid()) and a.policy_version='2026-12-10')
);

-- Add real comments so profile timelines can expose Post | Repost | Comment tabs.
create table if not exists public.community_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check(char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_post_comments_post_idx
  on public.community_post_comments(post_id,created_at desc);
create index if not exists community_post_comments_author_idx
  on public.community_post_comments(author_id,created_at desc);
alter table public.community_post_comments enable row level security;
grant select,insert,update,delete on public.community_post_comments to authenticated;
create policy "comments on visible posts are readable" on public.community_post_comments
for select to authenticated using(exists(
  select 1 from public.community_posts p where p.id=post_id and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
));
create policy "members comment on visible posts" on public.community_post_comments
for insert to authenticated with check(author_id=(select auth.uid()) and exists(
  select 1 from public.community_posts p where p.id=post_id and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
));
create policy "members edit their own comments" on public.community_post_comments
for update to authenticated using(author_id=(select auth.uid()))
with check(author_id=(select auth.uid()));
create policy "members delete their own comments" on public.community_post_comments
for delete to authenticated using(author_id=(select auth.uid()));

-- Poll creation is limited to the author of the related post; options are readable only with that post.
drop policy if exists "published polls are readable" on public.community_polls;
create policy "published polls are readable" on public.community_polls for select to anon,authenticated
using(exists(select 1 from public.community_posts p where p.id=post_id and p.status='published'
  and (not p.is_adult_content or (select public.community_can_view_adult_content()))));
create policy "authors create a poll for their post" on public.community_polls for insert to authenticated
with check(exists(select 1 from public.community_posts p where p.id=post_id and p.author_id=(select auth.uid())));
create policy "authors add poll options" on public.community_poll_options for insert to authenticated
with check(exists(select 1 from public.community_polls po join public.community_posts p on p.id=po.post_id
  where po.id=poll_id and p.author_id=(select auth.uid())));
drop policy if exists "poll options are readable" on public.community_poll_options;
create policy "poll options are readable" on public.community_poll_options for select to anon,authenticated
using(exists(select 1 from public.community_polls po join public.community_posts p on p.id=po.post_id
  where po.id=poll_id and p.status='published' and (not p.is_adult_content or (select public.community_can_view_adult_content()))));

-- Do not allow posting or commenting during the mandatory five-hour rest window.
create or replace function public.community_assert_not_in_focus_cooldown()
returns trigger language plpgsql set search_path=''
as $$
declare until_time timestamptz;
begin
  select cooldown_until into until_time from public.community_focus_state where user_id=new.author_id;
  if until_time is not null and until_time>now() then
    raise exception 'Community posting is paused for a wellbeing break until %.',until_time using errcode='P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists community_posts_focus_cooldown on public.community_posts;
create trigger community_posts_focus_cooldown before insert on public.community_posts
for each row execute function public.community_assert_not_in_focus_cooldown();
drop trigger if exists community_comments_focus_cooldown on public.community_post_comments;
create trigger community_comments_focus_cooldown before insert on public.community_post_comments
for each row execute function public.community_assert_not_in_focus_cooldown();

-- Feed ranking combines recency, followed accounts, language/level affinity and prior positive interactions.
create or replace function public.community_personalized_feed(p_limit integer default 40)
returns table(post_id uuid,ranking_score numeric)
language sql stable security definer set search_path=''
as $$
  with me as (
    select cp.id,cp.learning_language,cp.learning_level,cp.interests
    from public.community_profiles cp where cp.id=(select auth.uid())
  ),
  candidates as (
    select p.id,p.author_id,p.language,p.hashtags,p.created_at,
      case when exists(select 1 from public.community_follows f where f.follower_id=(select auth.uid()) and f.followed_id=p.author_id) then 4 else 0 end
      + case when p.language=(select learning_language from me) then 2 else 0 end
      + case when exists(select 1 from public.community_profiles ap where ap.id=p.author_id
          and ap.learning_language=(select learning_language from me)
          and ap.learning_level=(select learning_level from me)) then 2 else 0 end
      + case when exists(select 1 from public.community_post_likes l join public.community_posts lp on lp.id=l.post_id
          where l.user_id=(select auth.uid()) and lp.author_id=p.author_id) then 2 else 0 end
      + case when exists(select 1 from public.community_post_bookmarks b join public.community_posts bp on bp.id=b.post_id
          where b.user_id=(select auth.uid()) and bp.author_id=p.author_id) then 3 else 0 end
      + case when exists(select 1 from public.community_post_reposts r join public.community_posts rp on rp.id=r.post_id
          where r.user_id=(select auth.uid()) and rp.author_id=p.author_id) then 1.5 else 0 end
      + case when exists(select 1 from me where interests && p.hashtags) then 2 else 0 end
      + greatest(0,6-extract(epoch from (now()-p.created_at))/3600/8)
      as score
    from public.community_posts p
    where p.status='published'
      and (not p.is_adult_content or (select public.community_can_view_adult_content()))
      and p.author_id<>(select auth.uid())
      and not exists(select 1 from public.community_blocks b where b.blocker_id=(select auth.uid()) and b.blocked_id=p.author_id)
  )
  select c.id,c.score::numeric from candidates c
  order by c.score desc,c.created_at desc
  limit greatest(1,least(coalesce(p_limit,40),40));
$$;
revoke all on function public.community_personalized_feed(integer) from public,anon;
grant execute on function public.community_personalized_feed(integer) to authenticated;

