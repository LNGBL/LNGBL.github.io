-- Run the focus-cooldown check with the function owner's privileges.
-- The focus-state table intentionally remains inaccessible to browser roles.
-- The parent table's RLS policy validates author_id before this trigger runs.
create or replace function public.community_assert_not_in_focus_cooldown()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  until_time timestamptz;
begin
  select cooldown_until
    into until_time
    from public.community_focus_state
   where user_id = new.author_id;

  if until_time is not null and until_time > now() then
    raise exception 'Community posting is paused for a wellbeing break until %.', until_time
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

-- Trigger functions are invoked by their attached triggers, not exposed as RPC endpoints.
revoke all on function public.community_assert_not_in_focus_cooldown() from public, anon, authenticated;
