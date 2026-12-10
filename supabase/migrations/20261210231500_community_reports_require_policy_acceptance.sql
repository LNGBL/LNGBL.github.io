drop policy if exists "accepted users report published posts" on public.community_reports;
create policy "accepted users report published posts"
on public.community_reports for insert to authenticated
with check (
  reporter_id = (select auth.uid())
  and exists (
    select 1 from public.community_policy_acceptances a
    where a.user_id = (select auth.uid()) and a.policy_version = '2026-12-10'
  )
  and exists (
    select 1 from public.community_posts p
    where p.id = post_id and p.status = 'published'
  )
);