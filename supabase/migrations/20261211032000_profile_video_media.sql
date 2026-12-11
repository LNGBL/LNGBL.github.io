-- Add short profile videos while keeping the three-item cap and private object storage.
alter table public.community_profile_media
  drop constraint if exists community_profile_media_media_type_check;
alter table public.community_profile_media
  add constraint community_profile_media_media_type_check
  check (media_type in ('image','gif','video'));

update storage.buckets
set allowed_mime_types=array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm']
where id='community-media';
