grant select on public.community_blocks to anon, authenticated;
drop policy if exists "published posts and own posts are readable" on public.community_posts;
create policy "published posts and own posts are readable"
on public.community_posts for select to anon, authenticated
using (
  (
    status = 'published'
    and not exists (
      select 1
      from public.community_blocks b
      where b.blocker_id = (select auth.uid())
        and b.blocked_id = community_posts.author_id
    )
  )
  or author_id = (select auth.uid())
  or ((select auth.jwt())->'app_metadata'->>'role') in ('admin', 'moderator')
);