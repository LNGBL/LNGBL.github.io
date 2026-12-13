-- Tighten execution rights for trigger-only security-definer functions and consolidate UPDATE RLS.
revoke all on function public.community_detach_media_after_post_removal() from public, anon, authenticated;

drop policy if exists "authors remove own posts" on public.community_posts;
drop policy if exists "moderators update post status" on public.community_posts;
drop policy if exists "authors remove own posts or moderators update status" on public.community_posts;
create policy "authors remove own posts or moderators update status"
  on public.community_posts for update to authenticated
  using (
    (select public.is_community_moderator())
    or author_id = (select auth.uid())
  )
  with check (
    (select public.is_community_moderator())
    or (author_id = (select auth.uid()) and status = 'removed')
  );
