-- Direct publishing and real engagement for LangBlue Community.
-- Existing pending posts are intentionally left unchanged.
alter table public.community_posts alter column status set default 'published';
drop policy if exists "accepted users submit pending posts" on public.community_posts;
create policy "accepted users publish their own posts"
on public.community_posts for insert to authenticated
with check (
  author_id = (select auth.uid())
  and status = 'published'
  and exists (select 1 from public.community_profiles p where p.id = (select auth.uid()))
  and exists (select 1 from public.community_policy_acceptances a
    where a.user_id = (select auth.uid()) and a.policy_version = '2026-12-10')
);

create table if not exists public.community_post_likes (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id,user_id)
);
create index if not exists community_post_likes_user_idx on public.community_post_likes(user_id,created_at desc);
create table if not exists public.community_post_explore_suggestions (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id,user_id)
);
create index if not exists community_post_explore_suggestions_user_idx on public.community_post_explore_suggestions(user_id,created_at desc);
alter table public.community_post_likes enable row level security;
alter table public.community_post_explore_suggestions enable row level security;
grant select,insert,delete on public.community_post_likes to authenticated;
grant select,insert,delete on public.community_post_explore_suggestions to authenticated;
create policy "members read their own likes" on public.community_post_likes for select to authenticated using(user_id=(select auth.uid()));
create policy "members like published posts" on public.community_post_likes for insert to authenticated
with check(user_id=(select auth.uid()) and exists(select 1 from public.community_posts p where p.id=post_id and p.status='published'));
create policy "members remove their own likes" on public.community_post_likes for delete to authenticated using(user_id=(select auth.uid()));
create policy "members read their own explore suggestions" on public.community_post_explore_suggestions for select to authenticated using(user_id=(select auth.uid()));
create policy "members suggest published posts" on public.community_post_explore_suggestions for insert to authenticated
with check(user_id=(select auth.uid()) and exists(select 1 from public.community_posts p where p.id=post_id and p.status='published'));
create policy "members remove their own explore suggestions" on public.community_post_explore_suggestions for delete to authenticated using(user_id=(select auth.uid()));

-- Aggregate-only RPC: do not expose the identities of members who liked or suggested a post.
create or replace function public.community_post_engagement(p_post_ids uuid[])
returns table(post_id uuid,like_count bigint,suggestion_count bigint,liked_by_me boolean,suggested_by_me boolean)
language sql stable security definer set search_path=''
as $$
 select requested.post_id,
   coalesce(likes.like_count,0)::bigint,
   coalesce(suggestions.suggestion_count,0)::bigint,
   coalesce(likes.liked_by_me,false),
   coalesce(suggestions.suggested_by_me,false)
 from unnest(coalesce(p_post_ids,array[]::uuid[])) as requested(post_id)
 left join lateral (
   select count(*)::bigint as like_count,coalesce(bool_or(l.user_id=(select auth.uid())),false) as liked_by_me
   from public.community_post_likes l where l.post_id=requested.post_id
 ) likes on true
 left join lateral (
   select count(*)::bigint as suggestion_count,coalesce(bool_or(s.user_id=(select auth.uid())),false) as suggested_by_me
   from public.community_post_explore_suggestions s where s.post_id=requested.post_id
 ) suggestions on true
 where (select auth.uid()) is not null
 and exists(select 1 from public.community_posts p where p.id=requested.post_id and (p.status='published' or p.author_id=(select auth.uid())));
$$;
revoke all on function public.community_post_engagement(uuid[]) from public,anon,authenticated;
grant execute on function public.community_post_engagement(uuid[]) to authenticated;
