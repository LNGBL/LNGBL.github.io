-- Public timeline reads, aggregate poll results and consistent wellbeing cooldowns.
grant select on public.community_post_comments to anon;
drop policy if exists "comments on visible posts are readable" on public.community_post_comments;
create policy "comments on visible posts are readable"
on public.community_post_comments for select to anon,authenticated using(exists(
  select 1 from public.community_posts p where p.id=post_id and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
));
grant select on public.community_post_reposts to anon;

create or replace function public.community_poll_results(p_poll_ids uuid[])
returns table(poll_id uuid,option_id uuid,option_text text,vote_count bigint,voted_by_me boolean)
language sql stable security definer set search_path=''
as $$
  select o.poll_id,o.id,o.option_text,count(v.user_id)::bigint,
    coalesce(bool_or(v.user_id=(select auth.uid())),false)
  from public.community_poll_options o
  join public.community_polls po on po.id=o.poll_id
  join public.community_posts p on p.id=po.post_id and p.status='published'
  left join public.community_poll_votes v on v.option_id=o.id
  where o.poll_id=any(coalesce(p_poll_ids,'{}'::uuid[]))
    and cardinality(coalesce(p_poll_ids,'{}'::uuid[]))<=40
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
  group by o.poll_id,o.id,o.option_text,o.sort_order
  order by o.poll_id,o.sort_order;
$$;
revoke all on function public.community_poll_results(uuid[]) from public,anon;
grant execute on function public.community_poll_results(uuid[]) to authenticated;

create or replace function public.community_assert_social_action_allowed()
returns trigger language plpgsql set search_path=''
as $$
declare actor uuid; until_time timestamptz;
begin
  actor:=coalesce((to_jsonb(new)->>'user_id')::uuid,(to_jsonb(new)->>'author_id')::uuid);
  if actor is null then return new; end if;
  select cooldown_until into until_time from public.community_focus_state where user_id=actor;
  if until_time is not null and until_time>now() then
    raise exception 'Community interactions are paused for a wellbeing break until %.',until_time using errcode='P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists community_likes_focus_cooldown on public.community_post_likes;
create trigger community_likes_focus_cooldown before insert on public.community_post_likes
for each row execute function public.community_assert_social_action_allowed();
drop trigger if exists community_bookmarks_focus_cooldown on public.community_post_bookmarks;
create trigger community_bookmarks_focus_cooldown before insert on public.community_post_bookmarks
for each row execute function public.community_assert_social_action_allowed();
drop trigger if exists community_reposts_focus_cooldown on public.community_post_reposts;
create trigger community_reposts_focus_cooldown before insert on public.community_post_reposts
for each row execute function public.community_assert_social_action_allowed();
drop trigger if exists community_poll_votes_focus_cooldown on public.community_poll_votes;
create trigger community_poll_votes_focus_cooldown before insert on public.community_poll_votes
for each row execute function public.community_assert_social_action_allowed();
