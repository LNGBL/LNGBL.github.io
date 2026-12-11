-- LangBlue composer, polls, learning profile and public profile media.
alter table public.community_profiles
  add column if not exists language_role text not null default 'learner',
  add column if not exists language_level text not null default 'B1',
  add column if not exists media_paths text[] not null default '{}';

alter table public.community_profiles
  drop constraint if exists community_profiles_language_role_check,
  add constraint community_profiles_language_role_check
    check (language_role in ('learner','teacher')),
  drop constraint if exists community_profiles_language_level_check,
  add constraint community_profiles_language_level_check
    check (language_level in ('A1','A2','B1','B2','C1','C2')),
  drop constraint if exists community_profiles_media_paths_check,
  add constraint community_profiles_media_paths_check
    check (cardinality(media_paths) <= 3 and array_position(media_paths, null) is null);

grant insert (id, username, display_name, bio, interests, spotify_track_url, language_role, language_level, media_paths)
  on public.community_profiles to authenticated;
grant update (username, display_name, bio, interests, spotify_track_url, language_role, language_level, media_paths)
  on public.community_profiles to authenticated;

alter table public.community_posts
  add column if not exists link_url text,
  add column if not exists content_note text,
  add column if not exists poll_question text,
  add column if not exists poll_options text[] not null default '{}';

alter table public.community_posts
  drop constraint if exists community_posts_link_url_check,
  add constraint community_posts_link_url_check
    check (link_url is null or (link_url ~ '^https://[^[:space:]]+$' and char_length(link_url) <= 500)),
  drop constraint if exists community_posts_content_note_check,
  add constraint community_posts_content_note_check
    check (content_note is null or char_length(content_note) <= 160),
  drop constraint if exists community_posts_poll_check,
  add constraint community_posts_poll_check
    check (
      (poll_question is null and cardinality(poll_options) = 0)
      or (poll_question is not null and char_length(btrim(poll_question)) between 1 and 140
          and cardinality(poll_options) between 2 and 4
          and array_position(poll_options, null) is null)
    );

grant insert (author_id, body, language, link_url, content_note, poll_question, poll_options)
  on public.community_posts to authenticated;

create table if not exists public.community_poll_votes (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  option_index smallint not null check (option_index between 0 and 3),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists community_poll_votes_post_idx
  on public.community_poll_votes(post_id, option_index);
alter table public.community_poll_votes enable row level security;
revoke all on public.community_poll_votes from anon, authenticated;
grant select, insert, update, delete on public.community_poll_votes to authenticated;

drop policy if exists "members read their own poll votes" on public.community_poll_votes;
create policy "members read their own poll votes"
  on public.community_poll_votes for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "members vote on published polls" on public.community_poll_votes;
create policy "members vote on published polls"
  on public.community_poll_votes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.community_posts p
      where p.id = post_id and p.status = 'published'
        and p.poll_question is not null
        and option_index >= 0 and option_index < cardinality(p.poll_options)
    )
  );
drop policy if exists "members change their own poll vote" on public.community_poll_votes;
create policy "members change their own poll vote"
  on public.community_poll_votes for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.community_posts p
      where p.id = post_id and p.status = 'published'
        and p.poll_question is not null
        and option_index >= 0 and option_index < cardinality(p.poll_options)
    )
  );
drop policy if exists "members remove their own poll vote" on public.community_poll_votes;
create policy "members remove their own poll vote"
  on public.community_poll_votes for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.community_poll_results(p_post_id uuid)
returns table(option_index integer, option_text text, vote_count bigint, selected_by_me boolean)
language sql stable security definer set search_path = ''
as $$
  select options.ordinality::integer - 1,
         options.option_text,
         count(v.user_id)::bigint,
         coalesce(bool_or(v.user_id = (select auth.uid())), false)
  from public.community_posts p
  cross join lateral unnest(p.poll_options) with ordinality as options(option_text, ordinality)
  left join public.community_poll_votes v
    on v.post_id = p.id and v.option_index = options.ordinality::integer - 1
  where p.id = p_post_id and p.status = 'published'
    and p.poll_question is not null and (select auth.uid()) is not null
  group by options.ordinality, options.option_text
  order by options.ordinality;
$$;
revoke all on function public.community_poll_results(uuid) from public, anon;
grant execute on function public.community_poll_results(uuid) to authenticated;

-- Profile media is public by design; only the owner may upload/delete objects in their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('langblue-profile-media', 'langblue-profile-media', true, 15728640,
        array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "members upload their own profile media" on storage.objects;
create policy "members upload their own profile media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'langblue-profile-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "members update their own profile media" on storage.objects;
create policy "members update their own profile media"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'langblue-profile-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'langblue-profile-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "members delete their own profile media" on storage.objects;
create policy "members delete their own profile media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'langblue-profile-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
