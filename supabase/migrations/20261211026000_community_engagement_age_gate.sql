-- Ensure every engagement path respects the adult-content gate.
drop policy if exists "members like published posts" on public.community_post_likes;
create policy "members like published posts" on public.community_post_likes
for insert to authenticated with check(
  user_id=(select auth.uid()) and exists(
    select 1 from public.community_posts p where p.id=post_id and p.status='published'
      and (not p.is_adult_content or (select public.community_can_view_adult_content()))
  )
);

drop policy if exists "reposts are publicly visible" on public.community_post_reposts;
create policy "reposts are publicly visible" on public.community_post_reposts
for select to anon,authenticated using(exists(
  select 1 from public.community_posts p where p.id=post_id and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
));
drop policy if exists "members repost published posts" on public.community_post_reposts;
create policy "members repost published posts" on public.community_post_reposts
for insert to authenticated with check(
  user_id=(select auth.uid()) and exists(
    select 1 from public.community_posts p where p.id=post_id and p.status='published'
      and p.author_id<>(select auth.uid())
      and (not p.is_adult_content or (select public.community_can_view_adult_content()))
  )
);
