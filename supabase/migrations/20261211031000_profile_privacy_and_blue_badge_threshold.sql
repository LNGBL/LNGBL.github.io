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

-- Private profiles also hide their follow graph and profile media from other members.
drop policy if exists "community follows are public" on public.community_follows;
create policy "follow graph respects profile visibility"
  on public.community_follows for select to anon, authenticated
  using (
    follower_id = (select auth.uid())
    or followed_id = (select auth.uid())
    or (
      exists(select 1 from public.community_profiles follower_profile
        where follower_profile.id = follower_id and follower_profile.profile_visibility = 'public')
      and exists(select 1 from public.community_profiles followed_profile
        where followed_profile.id = followed_id and followed_profile.profile_visibility = 'public')
    )
  );

drop policy if exists "profile media is public" on public.community_profile_media;
create policy "profile media follows profile visibility"
  on public.community_profile_media for select to anon, authenticated
  using (exists(
    select 1 from public.community_profiles p
    where p.id = user_id
      and (p.profile_visibility = 'public' or p.id = (select auth.uid())
        or (select public.is_community_moderator()))
  ));

drop policy if exists "community media read registered paths" on storage.objects;
create policy "community media read registered paths"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'community-media'
    and (
      exists(
        select 1 from public.community_profile_media pm
        join public.community_profiles p on p.id = pm.user_id
        where pm.storage_path = name
          and (p.profile_visibility = 'public' or p.id = (select auth.uid())
            or (select public.is_community_moderator()))
      )
      or exists(
        select 1 from public.community_post_media pm
        join public.community_posts p on p.id = pm.post_id
        where pm.storage_path = name and pm.expires_at > now() and p.status = 'published'
          and (not p.is_adult_content or (select public.community_can_view_adult_content()))
      )
    )
  );
