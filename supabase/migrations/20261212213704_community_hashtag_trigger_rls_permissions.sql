-- Keep hashtag synchronization inside the database; browser roles must not write hashtag tables directly.
create or replace function community_private.community_sync_post_hashtags()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tag_value text;
  tag_id bigint;
  actor_id uuid;
begin
  actor_id := (select auth.uid());

  -- The parent post policies remain the source of authorization.
  -- This guard also prevents this privileged trigger from syncing tags for another
  -- member's post when a request has an authenticated user context.
  if actor_id is not null
     and actor_id is distinct from new.author_id
     and not coalesce((select public.is_community_moderator()), false) then
    raise exception 'You may only synchronize hashtags for your own post.'
      using errcode = '42501';
  end if;

  delete from public.community_post_hashtags
   where post_id = new.id;

  foreach tag_value in array coalesce(new.hashtags, '{}'::text[]) loop
    tag_value := lower(regexp_replace(trim(tag_value), '^#', ''));
    if tag_value ~ '^[a-z0-9_]{1,50}$' then
      insert into public.community_hashtags(tag)
      values (tag_value)
      on conflict (tag) do update set tag = excluded.tag
      returning id into tag_id;

      insert into public.community_post_hashtags(post_id, hashtag_id)
      values (new.id, tag_id)
      on conflict do nothing;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function community_private.community_sync_post_hashtags() from public, anon, authenticated;

drop trigger if exists community_posts_sync_hashtags on public.community_posts;
create trigger community_posts_sync_hashtags
after insert or update of hashtags on public.community_posts
for each row execute function community_private.community_sync_post_hashtags();

-- The previous public trigger function is no longer used and must not be callable.
revoke all on function public.community_sync_post_hashtags() from public, anon, authenticated;