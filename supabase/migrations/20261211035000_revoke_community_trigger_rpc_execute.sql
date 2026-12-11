-- Trigger-only SECURITY DEFINER functions are not public RPC endpoints.
-- Triggers continue to execute these functions when their owning tables are changed.
revoke all on function public.community_assign_blue_badge_after_follow() from public, anon, authenticated;
revoke all on function public.community_award_birthday_like_tokens() from public, anon, authenticated;
revoke all on function public.community_sync_profile_media_count() from public, anon, authenticated;
