-- Correct security and activity accounting details for Community v2.
grant execute on function public.community_can_view_adult_content() to anon,authenticated;

create or replace function public.community_protect_profile_system_fields()
returns trigger language plpgsql set search_path=''
as $$
begin
  if auth.uid() is not null and current_user not in ('postgres','service_role') and not public.is_community_moderator() then
    if tg_op='INSERT' then
      new.age_gate_status:='unverified';
      new.age_verified_at:=null;
      new.blue_verified:=false;
      new.gold_verified:=false;
      new.profile_media_count:=0;
    else
      new.age_gate_status:=old.age_gate_status;
      new.age_verified_at:=old.age_verified_at;
      new.blue_verified:=old.blue_verified;
      new.gold_verified:=old.gold_verified;
      new.profile_media_count:=old.profile_media_count;
      if old.birth_month is not null or old.birth_day is not null then
        new.birth_month:=old.birth_month;
        new.birth_day:=old.birth_day;
      end if;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.community_sync_profile_media_count()
returns trigger language plpgsql security definer set search_path=''
as $$
declare target_user uuid;
begin
  if tg_op='DELETE' then
    target_user:=old.user_id;
  else
    target_user:=new.user_id;
  end if;
  update public.community_profiles cp
    set profile_media_count=(select count(*)::smallint from public.community_profile_media m where m.user_id=target_user)
    where cp.id=target_user;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

drop policy if exists "members bookmark published posts" on public.community_post_bookmarks;
create policy "members bookmark published posts" on public.community_post_bookmarks
for insert to authenticated with check(
  user_id=(select auth.uid()) and exists(
    select 1 from public.community_posts p where p.id=post_id and p.status='published'
      and (not p.is_adult_content or (select public.community_can_view_adult_content()))
  )
);

drop policy if exists "members read active media on visible posts" on public.community_post_media;
create policy "members read active media on visible posts" on public.community_post_media
for select to authenticated using(expires_at>now() and exists(
  select 1 from public.community_posts p where p.id=post_id and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
));

create or replace function public.community_record_post_view(p_post_id uuid)
returns bigint language plpgsql security definer set search_path=''
as $$
declare total bigint;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  insert into public.community_post_views(post_id,viewer_id)
  select p.id,(select auth.uid()) from public.community_posts p
  where p.id=p_post_id and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
  on conflict do nothing;
  select count(*) into total from public.community_post_views where post_id=p_post_id;
  return coalesce(total,0);
end;
$$;

-- Replace client-supplied activity seconds with server-measured elapsed time.
alter table public.community_focus_state
  add column if not exists last_activity_at timestamptz not null default now();
drop function if exists public.community_record_active_seconds(integer);
create or replace function public.community_record_active_seconds()
returns table(active_seconds integer,cooldown_until timestamptz)
language plpgsql security definer set search_path=''
as $$
declare state public.community_focus_state%rowtype; elapsed integer;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  insert into public.community_focus_state(user_id) values((select auth.uid())) on conflict(user_id) do nothing;
  select * into state from public.community_focus_state where user_id=(select auth.uid()) for update;
  if state.cooldown_until is not null and state.cooldown_until>now() then
    return query select state.active_seconds,state.cooldown_until; return;
  end if;
  if state.cooldown_until is not null and state.cooldown_until<=now() then
    update public.community_focus_state
      set active_seconds=0,window_started_at=now(),cooldown_until=null,last_activity_at=now()
      where user_id=(select auth.uid());
    state.active_seconds:=0;
    state.last_activity_at:=now();
  end if;
  elapsed:=greatest(0,least(60,floor(extract(epoch from (now()-state.last_activity_at)))::integer));
  state.active_seconds:=least(18000,state.active_seconds+elapsed);
  state.cooldown_until:=case when state.active_seconds>=18000 then now()+interval '5 hours' else null end;
  update public.community_focus_state set active_seconds=state.active_seconds,
    cooldown_until=state.cooldown_until,last_activity_at=now(),updated_at=now()
    where user_id=(select auth.uid());
  return query select state.active_seconds,state.cooldown_until;
end;
$$;
revoke all on function public.community_record_active_seconds() from public,anon;
grant execute on function public.community_record_active_seconds() to authenticated;

-- Poll votes must reference an option belonging to the same poll.
drop policy if exists "members vote once in a poll" on public.community_poll_votes;
create policy "members vote once in a poll" on public.community_poll_votes
for insert to authenticated with check(
  user_id=(select auth.uid())
  and exists(select 1 from public.community_poll_options o where o.id=option_id and o.poll_id=poll_id)
  and exists(select 1 from public.community_polls p join public.community_posts post on post.id=p.post_id
    where p.id=poll_id and post.status='published' and (p.expires_at is null or p.expires_at>now())
      and (not post.is_adult_content or (select public.community_can_view_adult_content())))
);

create or replace function public.community_post_social_stats(p_post_ids uuid[])
returns table(post_id uuid,view_count bigint,repost_count bigint,bookmark_count bigint,comment_count bigint)
language sql stable security definer set search_path=''
as $$
  select p.id,
    (select count(*) from public.community_post_views v where v.post_id=p.id),
    (select count(*) from public.community_post_reposts r where r.post_id=p.id),
    (select count(*) from public.community_post_bookmarks b where b.post_id=p.id),
    (select count(*) from public.community_post_comments c where c.post_id=p.id)
  from public.community_posts p
  where p.id=any(coalesce(p_post_ids,'{}'::uuid[]))
    and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
    and cardinality(coalesce(p_post_ids,'{}'::uuid[]))<=40;
$$;
revoke all on function public.community_post_social_stats(uuid[]) from public,anon;
grant execute on function public.community_post_social_stats(uuid[]) to authenticated;

