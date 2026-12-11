-- LangBlue direct-publication policy: no pre-publication review.
-- Apply only after reviewing the migration chain in a Supabase preview project.

drop policy if exists "accepted members submit research posts for review" on public.community_posts;
drop policy if exists "accepted members publish research posts directly" on public.community_posts;

create policy "accepted members publish research posts directly"
on public.community_posts for insert to authenticated
with check (
  author_id = (select auth.uid())
  and status = 'published'
  and language in ('en','fa')
  and is_adult_content is false
  and exists (select 1 from public.community_profiles p where p.id = (select auth.uid()))
  and exists (
    select 1 from public.community_policy_acceptances a
    where a.user_id = (select auth.uid())
      and a.policy_version = '2026-12-11-r3'
  )
);

comment on policy "accepted members publish research posts directly" on public.community_posts
  is 'Accepted members publish their own Persian or English research posts directly; there is no pre-publication approval step. Authors remain responsible for their content.';

-- Existing submissions were made under the research-only attestation and are released
-- from the obsolete pre-publication queue when this policy is deployed.
update public.community_posts
set status = 'published'
where status = 'pending'
  and language in ('en','fa')
  and is_adult_content is false;
