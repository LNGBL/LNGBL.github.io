-- Private Storage bucket for profile media and short-lived post image slideshows.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'community-media','community-media',false,8388608,
  array['image/jpeg','image/png','image/webp','image/gif']
)
on conflict(id) do update set
  public=false,file_size_limit=8388608,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists "community media uploads own folder" on storage.objects;
create policy "community media uploads own folder"
on storage.objects for insert to authenticated
with check(bucket_id='community-media' and split_part(name,'/',1)=(select auth.uid())::text);

drop policy if exists "community media read registered paths" on storage.objects;
create policy "community media read registered paths"
on storage.objects for select to anon,authenticated
using(
  bucket_id='community-media' and (
    exists(select 1 from public.community_profile_media pm where pm.storage_path=name)
    or exists(
      select 1 from public.community_post_media pm
      join public.community_posts p on p.id=pm.post_id
      where pm.storage_path=name and pm.expires_at>now() and p.status='published'
        and (not p.is_adult_content or (select public.community_can_view_adult_content()))
    )
  )
);

drop policy if exists "community media delete own paths" on storage.objects;
create policy "community media delete own paths"
on storage.objects for delete to authenticated
using(bucket_id='community-media' and split_part(name,'/',1)=(select auth.uid())::text);

-- Post-media rows can be read by guests only while the post and media are visible.
grant select on public.community_post_media to anon;
drop policy if exists "members read active media on visible posts" on public.community_post_media;
create policy "members read active media on visible posts"
on public.community_post_media for select to anon,authenticated
using(expires_at>now() and exists(
  select 1 from public.community_posts p where p.id=post_id and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
));

create or replace function public.community_validate_media_path()
returns trigger language plpgsql set search_path=''
as $$
declare expected_prefix text;
begin
  if tg_table_name='community_profile_media' then
    expected_prefix:=new.user_id::text||'/profile/';
  else
    expected_prefix:=new.owner_id::text||'/posts/'||new.post_id::text||'/';
  end if;
  if left(new.storage_path,length(expected_prefix))<>expected_prefix then
    raise exception 'Media must be stored in the owner''s assigned folder.' using errcode='23514';
  end if;
  return new;
end;
$$;
drop trigger if exists community_profile_media_path_guard on public.community_profile_media;
create trigger community_profile_media_path_guard before insert on public.community_profile_media
for each row execute function public.community_validate_media_path();
drop trigger if exists community_post_media_path_guard on public.community_post_media;
create trigger community_post_media_path_guard before insert on public.community_post_media
for each row execute function public.community_validate_media_path();
