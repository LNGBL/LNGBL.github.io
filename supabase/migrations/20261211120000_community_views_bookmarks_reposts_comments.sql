create table if not exists public.community_post_views (
 post_id uuid not null references public.community_posts(id) on delete cascade,
 viewer_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key (post_id, viewer_id)
);
create table if not exists public.community_post_bookmarks (
 post_id uuid not null references public.community_posts(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key (post_id, user_id)
);
create table if not exists public.community_post_reposts (
 post_id uuid not null references public.community_posts(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key (post_id, user_id)
);
create table if not exists public.community_comments (
 id uuid primary key default gen_random_uuid(),
 post_id uuid not null references public.community_posts(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 body text not null check (char_length(btrim(body)) between 1 and 1200),
 created_at timestamptz not null default now()
);
create index if not exists community_post_views_post_idx on public.community_post_views(post_id);
create index if not exists community_post_reposts_user_created_idx on public.community_post_reposts(user_id, created_at desc);
create index if not exists community_comments_post_created_idx on public.community_comments(post_id, created_at asc);
create index if not exists community_comments_author_created_idx on public.community_comments(author_id, created_at desc);
alter table public.community_post_views enable row level security;
alter table public.community_post_bookmarks enable row level security;
alter table public.community_post_reposts enable row level security;
alter table public.community_comments enable row level security;
revoke all on public.community_post_views from anon, authenticated;
revoke all on public.community_post_bookmarks from anon, authenticated;
revoke all on public.community_post_reposts from anon, authenticated;
revoke all on public.community_comments from anon, authenticated;
grant insert on public.community_post_views to authenticated;
grant select, insert, delete on public.community_post_bookmarks to authenticated;
grant select, insert, delete on public.community_post_reposts to authenticated;
grant select, insert, update, delete on public.community_comments to authenticated;
create policy "Members record their own unique views" on public.community_post_views
 for insert to authenticated with check (
 viewer_id = (select auth.uid())
 and exists (select 1 from public.community_posts p where p.id = post_id and p.status = 'published' and p.author_id <> (select auth.uid()))
);
create policy "Members read their own bookmarks" on public.community_post_bookmarks
 for select to authenticated using (user_id = (select auth.uid()));
create policy "Members create their own bookmarks" on public.community_post_bookmarks
 for insert to authenticated with check (
 user_id = (select auth.uid()) and exists (select 1 from public.community_posts p where p.id = post_id and p.status = 'published')
);
create policy "Members delete their own bookmarks" on public.community_post_bookmarks
 for delete to authenticated using (user_id = (select auth.uid()));
create policy "Members read reposts of published posts" on public.community_post_reposts
 for select to authenticated using (exists (select 1 from public.community_posts p where p.id = post_id and p.status = 'published'));
create policy "Members create their own reposts" on public.community_post_reposts
 for insert to authenticated with check (
 user_id = (select auth.uid())
 and exists (select 1 from public.community_posts p where p.id = post_id and p.status = 'published' and p.author_id <> (select auth.uid()))
);
create policy "Members delete their own reposts" on public.community_post_reposts
 for delete to authenticated using (user_id = (select auth.uid()));
create policy "Members read comments on visible posts" on public.community_comments
 for select to authenticated using (
 exists (select 1 from public.community_posts p where p.id = post_id and p.status = 'published')
 or author_id = (select auth.uid())
);
create policy "Members comment as themselves on published posts" on public.community_comments
 for insert to authenticated with check (
 author_id = (select auth.uid()) and exists (select 1 from public.community_posts p where p.id = post_id and p.status = 'published')
);
create policy "Members edit their own comments" on public.community_comments
 for update to authenticated using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "Members delete their own comments" on public.community_comments
 for delete to authenticated using (author_id = (select auth.uid()));
drop function if exists public.community_post_engagement(uuid[]);
create function public.community_post_engagement(p_post_ids uuid[])
returns table(post_id uuid, like_count bigint, suggestion_count bigint, liked_by_me boolean, suggested_by_me boolean,
 view_count bigint, repost_count bigint, comment_count bigint, bookmarked_by_me boolean, reposted_by_me boolean)
language sql stable security definer set search_path = ''
as $function$
 select requested.post_id,
  coalesce(likes.like_count,0)::bigint, coalesce(suggestions.suggestion_count,0)::bigint,
  coalesce(likes.liked_by_me,false), coalesce(suggestions.suggested_by_me,false),
  coalesce(views.view_count,0)::bigint, coalesce(reposts.repost_count,0)::bigint,
  coalesce(comments.comment_count,0)::bigint, coalesce(bookmarks.bookmarked_by_me,false),
  coalesce(reposts.reposted_by_me,false)
 from unnest(coalesce(p_post_ids,array[]::uuid[])) as requested(post_id)
 left join lateral (
  select count(*)::bigint as like_count, coalesce(bool_or(l.user_id=(select auth.uid())),false) as liked_by_me
  from public.community_post_likes l where l.post_id=requested.post_id
 ) likes on true
 left join lateral (
  select count(*)::bigint as suggestion_count, coalesce(bool_or(s.user_id=(select auth.uid())),false) as suggested_by_me
  from public.community_post_explore_suggestions s where s.post_id=requested.post_id
 ) suggestions on true
 left join lateral (select count(*)::bigint as view_count from public.community_post_views v where v.post_id=requested.post_id) views on true
 left join lateral (
  select count(*)::bigint as repost_count, coalesce(bool_or(r.user_id=(select auth.uid())),false) as reposted_by_me
  from public.community_post_reposts r where r.post_id=requested.post_id
 ) reposts on true
 left join lateral (select count(*)::bigint as comment_count from public.community_comments c where c.post_id=requested.post_id) comments on true
 left join lateral (
  select exists(select 1 from public.community_post_bookmarks b where b.post_id=requested.post_id and b.user_id=(select auth.uid())) as bookmarked_by_me
 ) bookmarks on true
 where (select auth.uid()) is not null
  and cardinality(coalesce(p_post_ids,array[]::uuid[])) <= 40
  and exists(select 1 from public.community_posts p where p.id=requested.post_id and (p.status='published' or p.author_id=(select auth.uid())));
$function$;
revoke all on function public.community_post_engagement(uuid[]) from public, anon;
grant execute on function public.community_post_engagement(uuid[]) to authenticated;
