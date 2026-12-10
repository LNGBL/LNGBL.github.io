create index if not exists community_blocks_blocked_id_idx on public.community_blocks (blocked_id);
create index if not exists community_reports_post_id_idx on public.community_reports (post_id);

drop policy if exists "published posts and own posts are readable" on public.community_posts;
create policy "published posts and own posts are readable"
on public.community_posts for select to anon, authenticated
using (
  status = 'published'
  or author_id = (select auth.uid())
  or ((select auth.jwt())->'app_metadata'->>'role') in ('admin', 'moderator')
);

drop policy if exists "moderators update post status" on public.community_posts;
create policy "moderators update post status"
on public.community_posts for update to authenticated
using (((select auth.jwt())->'app_metadata'->>'role') in ('admin', 'moderator'))
with check (((select auth.jwt())->'app_metadata'->>'role') in ('admin', 'moderator'));

drop policy if exists "reporters read own reports and moderators review all" on public.community_reports;
create policy "reporters read own reports and moderators review all"
on public.community_reports for select to authenticated
using (
  reporter_id = (select auth.uid())
  or ((select auth.jwt())->'app_metadata'->>'role') in ('admin', 'moderator')
);

drop policy if exists "moderators update report status" on public.community_reports;
create policy "moderators update report status"
on public.community_reports for update to authenticated
using (((select auth.jwt())->'app_metadata'->>'role') in ('admin', 'moderator'))
with check (((select auth.jwt())->'app_metadata'->>'role') in ('admin', 'moderator'));