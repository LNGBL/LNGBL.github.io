-- Align the live Community MVP with the freedom-of-expression agreement and harden RPC access.
-- Apply only after reviewing the complete Community v2 migration chain in a preview project.

-- Users must explicitly accept the revised agreement before publishing or creating a profile.
drop policy if exists "accepted users publish their own posts" on public.community_posts;
create policy "accepted users publish their own posts"
on public.community_posts for insert to authenticated
with check (
  author_id=(select auth.uid())
  and status='published'
  and is_adult_content is false
  and exists(select 1 from public.community_profiles p where p.id=(select auth.uid()))
  and exists(select 1 from public.community_policy_acceptances a
    where a.user_id=(select auth.uid()) and a.policy_version='2026-12-11')
);

drop policy if exists "users create own profile after accepting policy" on public.community_profiles;
create policy "users create own profile after accepting policy"
on public.community_profiles for insert to authenticated
with check (
  id=(select auth.uid())
  and exists(select 1 from public.community_policy_acceptances a
    where a.user_id=(select auth.uid()) and a.policy_version='2026-12-11')
);

-- Adult-only material is unavailable in this release. A self-declared age or moderator-set
-- profile flag is not an age-verification provider and cannot unlock this content.
create or replace function public.community_can_view_adult_content()
returns boolean language sql stable security invoker set search_path=''
as $$ select false; $$;
revoke all on function public.community_can_view_adult_content() from public,anon,authenticated;
grant execute on function public.community_can_view_adult_content() to anon,authenticated;

drop policy if exists "published posts and own posts are readable" on public.community_posts;
create policy "published posts and own posts are readable"
on public.community_posts for select to anon,authenticated
using (
  is_adult_content is false
  and (
    status='published'
    or author_id=(select auth.uid())
    or (select public.is_community_moderator())
  )
);

alter table public.community_posts
  drop constraint if exists community_posts_adult_content_disabled_check;
alter table public.community_posts
  add constraint community_posts_adult_content_disabled_check
  check (is_adult_content is false);

-- Replace the former political-report category with objective policy red flags.
update public.community_reports set reason='other' where reason='political';
alter table public.community_reports
  drop constraint if exists community_reports_reason_check;
alter table public.community_reports
  add constraint community_reports_reason_check
  check (reason = any (array[
    'threats','harassment','spam','impersonation','privacy','illegal','other'
  ]::text[]));

-- Keep the existing engagement RPC contract, but move privileged aggregation out of
-- the exposed public schema. The public endpoint itself runs as SECURITY INVOKER.
create schema if not exists community_private;
revoke all on schema community_private from public,anon,authenticated;
grant usage on schema community_private to authenticated;

create or replace function community_private.community_post_engagement(p_post_ids uuid[])
returns table(
  post_id uuid,
  like_count bigint,
  suggestion_count bigint,
  liked_by_me boolean,
  suggested_by_me boolean
)
language sql stable security definer set search_path=''
as $$
  select requested.post_id,
    coalesce(likes.like_count,0)::bigint,
    coalesce(suggestions.suggestion_count,0)::bigint,
    coalesce(likes.liked_by_me,false),
    coalesce(suggestions.suggested_by_me,false)
  from unnest(coalesce(p_post_ids,array[]::uuid[])) as requested(post_id)
  left join lateral (
    select count(*)::bigint as like_count,
      coalesce(bool_or(l.user_id=(select auth.uid())),false) as liked_by_me
    from public.community_post_likes l where l.post_id=requested.post_id
  ) likes on true
  left join lateral (
    select count(*)::bigint as suggestion_count,
      coalesce(bool_or(s.user_id=(select auth.uid())),false) as suggested_by_me
    from public.community_post_explore_suggestions s where s.post_id=requested.post_id
  ) suggestions on true
  where (select auth.uid()) is not null
    and cardinality(coalesce(p_post_ids,array[]::uuid[]))<=40
    and exists(
      select 1 from public.community_posts p
      where p.id=requested.post_id
        and p.is_adult_content is false
        and (p.status='published' or p.author_id=(select auth.uid()))
    );
$$;
revoke all on function community_private.community_post_engagement(uuid[]) from public,anon,authenticated;
grant execute on function community_private.community_post_engagement(uuid[]) to authenticated;

create or replace function public.community_post_engagement(p_post_ids uuid[])
returns table(
  post_id uuid,
  like_count bigint,
  suggestion_count bigint,
  liked_by_me boolean,
  suggested_by_me boolean
)
language sql stable security invoker set search_path=''
as $$
  select * from community_private.community_post_engagement(p_post_ids);
$$;
revoke all on function public.community_post_engagement(uuid[]) from public,anon;
grant execute on function public.community_post_engagement(uuid[]) to authenticated;
