-- User-controlled profile privacy and the final 100,000-follower blue badge threshold.
alter table public.community_profiles
  add column if not exists profile_visibility text not null default 'public';

alter table public.community_profiles
  drop constraint if exists community_profiles_profile_visibility_check,
  add constraint community_profiles_profile_visibility_check
    check (profile_visibility in ('public','private'));

grant select (profile_visibility) on public.community_profiles to anon, authenticated;
grant insert (profile_visibility) on public.community_profiles to authenticated;
grant update (profile_visibility) on public.community_profiles to authenticated;

drop policy if exists "profiles are public" on public.community_profiles;
drop policy if exists "public profiles and owners can be read" on public.community_profiles;
create policy "public profiles and owners can be read"
  on public.community_profiles for select to anon, authenticated
  using (
    profile_visibility = 'public'
    or id = (select auth.uid())
    or (select public.is_community_moderator())
  );

alter table public.community_platform_settings
  alter column blue_badge_threshold set default 100000;
alter table public.community_platform_settings
  alter column blue_badge_next_threshold set default 100000;
update public.community_platform_settings
set blue_badge_threshold = 100000,
    blue_badge_next_threshold = 100000,
    updated_at = now()
where singleton = true;
