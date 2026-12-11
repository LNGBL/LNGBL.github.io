-- LangBlue independent research-only publishing policy.
-- Apply only after reviewing the migration chain in a Supabase preview project.

drop policy if exists "accepted users publish their own posts" on public.community_posts;
create policy "accepted members submit research posts for review"
on public.community_posts for insert to authenticated
with check (
  author_id = (select auth.uid())
  and status = 'pending'
  and language in ('en','fa')
  and is_adult_content is false
  and exists (select 1 from public.community_profiles p where p.id = (select auth.uid()))
  and exists (
    select 1 from public.community_policy_acceptances a
    where a.user_id = (select auth.uid())
      and a.policy_version = '2026-12-11-r2'
  )
);

alter table public.community_posts
  drop constraint if exists community_posts_language_research_policy_check;
alter table public.community_posts
  add constraint community_posts_language_research_policy_check
  check (language in ('en','fa'));

comment on policy "accepted members submit research posts for review" on public.community_posts
  is 'New submissions must be Persian or English, pending moderation, and made by members who accepted the research-only agreement.';

-- Free-form comments and polls are paused until they have equivalent research moderation.
revoke insert on public.community_post_comments from authenticated;
revoke insert on public.community_polls from authenticated;
revoke insert on public.community_poll_options from authenticated;
