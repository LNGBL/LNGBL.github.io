-- Safe, original reaction system. External sticker artwork is not bundled; only reaction keys are stored.
create table if not exists public.community_post_reactions (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction_key text not null check(reaction_key in ('heart','laugh','surprised','sad','clap','sparkle')),
  created_at timestamptz not null default now(),
  primary key(post_id,user_id,reaction_key)
);
create index if not exists community_post_reactions_post_idx on public.community_post_reactions(post_id);
alter table public.community_post_reactions enable row level security;
grant select,insert,delete on public.community_post_reactions to authenticated;
create policy "members read their own reactions" on public.community_post_reactions
for select to authenticated using(user_id=(select auth.uid()));
create policy "members react to visible posts" on public.community_post_reactions
for insert to authenticated with check(user_id=(select auth.uid()) and exists(
  select 1 from public.community_posts p where p.id=post_id and p.status='published'
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
));
create policy "members remove their own reactions" on public.community_post_reactions
for delete to authenticated using(user_id=(select auth.uid()));
drop trigger if exists community_reactions_focus_cooldown on public.community_post_reactions;
create trigger community_reactions_focus_cooldown before insert on public.community_post_reactions
for each row execute function public.community_assert_social_action_allowed();

create or replace function public.community_post_reaction_stats(p_post_ids uuid[])
returns table(post_id uuid,reaction_key text,reaction_count bigint,reacted_by_me boolean)
language sql stable security definer set search_path=''
as $$
  select r.post_id,r.reaction_key,count(*)::bigint,
    coalesce(bool_or(r.user_id=(select auth.uid())),false)
  from public.community_post_reactions r
  join public.community_posts p on p.id=r.post_id and p.status='published'
  where r.post_id=any(coalesce(p_post_ids,'{}'::uuid[]))
    and cardinality(coalesce(p_post_ids,'{}'::uuid[]))<=40
    and (not p.is_adult_content or (select public.community_can_view_adult_content()))
  group by r.post_id,r.reaction_key;
$$;
revoke all on function public.community_post_reaction_stats(uuid[]) from public,anon;
grant execute on function public.community_post_reaction_stats(uuid[]) to authenticated;
