-- Improve peer-learning diversity and identify the two official LangBlue accounts.
update public.community_profiles
set gold_verified=true
where lower(username) in ('langblue','power')
   or lower(display_name) in ('power','power 👨');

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
      exists(select 1 from public.community_profiles ap where ap.id=p.author_id
        and ap.learning_language=(select learning_language from me)
        and ap.learning_level=(select learning_level from me)
        and (select learning_level from me) is not null) as peer_level,
      (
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
      )::numeric as score
    from public.community_posts p
    where p.status='published'
      and (not p.is_adult_content or (select public.community_can_view_adult_content()))
      and p.author_id<>(select auth.uid())
      and not exists(select 1 from public.community_blocks b where b.blocker_id=(select auth.uid()) and b.blocked_id=p.author_id)
  ),
  peer_ranked as (
    select c.*,row_number() over(order by score desc,created_at desc) as rn
    from candidates c where peer_level
  ),
  cross_ranked as (
    select c.*,row_number() over(order by score desc,created_at desc) as rn
    from candidates c where not peer_level
  ),
  interleaved as (
    select id as post_id,score as ranking_score,((rn-1)/7)*10+((rn-1)%7)+1 as display_order from peer_ranked
    union all
    select id as post_id,score as ranking_score,((rn-1)/3)*10+((rn-1)%3)+8 as display_order from cross_ranked
  )
  select post_id,ranking_score from interleaved
  order by display_order,ranking_score desc
  limit greatest(1,least(coalesce(p_limit,40),40));
$$;
revoke all on function public.community_personalized_feed(integer) from public,anon;
grant execute on function public.community_personalized_feed(integer) to authenticated;
