-- Extend LangBlue community post publishing to Uzbek.
-- Existing English/Persian posts and the current research-only agreement remain unchanged.

drop policy if exists "accepted members publish research posts directly" on public.community_posts;
create policy "accepted members publish research posts directly"
on public.community_posts for insert to authenticated
with check (
  author_id = (select auth.uid())
  and status = 'published'
  and language in ('en','fa','uz')
  and is_adult_content is false
  and exists (
    select 1 from public.community_profiles p
    where p.id = (select auth.uid())
  )
  and exists (
    select 1 from public.community_policy_acceptances a
    where a.user_id = (select auth.uid())
      and a.policy_version = '2026-12-11-r3'
  )
);

alter table public.community_posts
  drop constraint if exists community_posts_language_research_policy_check;

alter table public.community_posts
  add constraint community_posts_language_research_policy_check
  check (language in ('en','fa','uz'));

comment on policy "accepted members publish research posts directly" on public.community_posts
  is 'Accepted members publish their own Persian, English or Uzbek research posts directly; political activity remains prohibited and authors remain responsible for their content.';
