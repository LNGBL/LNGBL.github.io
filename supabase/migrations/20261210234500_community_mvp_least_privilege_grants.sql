-- Tighten Supabase default table-wide grants; expose only required operations.
revoke all on table public.community_policy_acceptances from anon, authenticated, public;
revoke all on table public.community_profiles from anon, authenticated, public;
revoke all on table public.community_posts from anon, authenticated, public;
revoke all on table public.community_reports from anon, authenticated, public;
revoke all on table public.community_blocks from anon, authenticated, public;

grant select on public.community_policy_acceptances to authenticated;
grant insert (user_id, policy_version) on public.community_policy_acceptances to authenticated;

grant select on public.community_profiles to anon, authenticated;
grant insert (id, username, display_name, bio) on public.community_profiles to authenticated;
grant update (username, display_name, bio) on public.community_profiles to authenticated;

grant select on public.community_posts to anon, authenticated;
grant insert (author_id, body, language) on public.community_posts to authenticated;
grant delete on public.community_posts to authenticated;
grant update (status) on public.community_posts to authenticated;

grant select on public.community_reports to authenticated;
grant insert (reporter_id, post_id, reason, details) on public.community_reports to authenticated;
grant update (status) on public.community_reports to authenticated;

grant select on public.community_blocks to authenticated;
grant insert (blocker_id, blocked_id) on public.community_blocks to authenticated;
grant delete on public.community_blocks to authenticated;