-- Bound aggregate engagement requests to the 40-post page size.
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
 and cardinality(coalesce(p_post_ids,array[]::uuid[])) <= 40
 and exists(select 1 from public.community_posts p where p.id=requested.post_id and (p.status='published' or p.author_id=(select auth.uid())));
$$;