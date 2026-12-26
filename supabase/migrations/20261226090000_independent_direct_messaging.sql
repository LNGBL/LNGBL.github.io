-- LangBlue independent direct messaging foundation.
-- No third-party messaging provider or external messaging API is used.
-- First contact is request-based; recipients must accept before a conversation opens.

create table if not exists public.community_direct_conversations (
  id uuid primary key default gen_random_uuid(),
  user_low_id uuid not null references auth.users(id) on delete cascade,
  user_high_id uuid not null references auth.users(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  last_message_at timestamptz,
  constraint community_direct_conversations_pair_order
    check (user_low_id < user_high_id),
  constraint community_direct_conversations_requester_pair
    check (requested_by = user_low_id or requested_by = user_high_id)
);

-- A declined request remains in history. A new request may be started later,
-- while only one pending/accepted conversation can exist for a pair.
create unique index if not exists community_direct_conversations_active_pair_uq
  on public.community_direct_conversations(user_low_id,user_high_id)
  where status in ('pending','accepted');
create index if not exists community_direct_conversations_low_recent_idx
  on public.community_direct_conversations(user_low_id,last_message_at desc nulls last);
create index if not exists community_direct_conversations_high_recent_idx
  on public.community_direct_conversations(user_high_id,last_message_at desc nulls last);

create table if not exists public.community_direct_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null
    references public.community_direct_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now()
);
create index if not exists community_direct_messages_conversation_recent_idx
  on public.community_direct_messages(conversation_id,created_at desc);

create table if not exists public.community_direct_conversation_state (
  conversation_id uuid not null
    references public.community_direct_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz,
  archived_at timestamptz,
  muted_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key(conversation_id,user_id)
);
create index if not exists community_direct_conversation_state_user_idx
  on public.community_direct_conversation_state(user_id,archived_at);

create table if not exists public.community_direct_message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null
    references public.community_direct_messages(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null
    check (reason in ('harassment','spam','threats','privacy','other')),
  details text not null default '' check (char_length(details) <= 500),
  status text not null default 'pending' check (status in ('pending','reviewed','actioned')),
  created_at timestamptz not null default now(),
  unique(message_id,reporter_id)
);

alter table public.community_direct_conversations enable row level security;
alter table public.community_direct_messages enable row level security;
alter table public.community_direct_conversation_state enable row level security;
alter table public.community_direct_message_reports enable row level security;

revoke all on public.community_direct_conversations from anon,authenticated;
revoke all on public.community_direct_messages from anon,authenticated;
revoke all on public.community_direct_conversation_state from anon,authenticated;
revoke all on public.community_direct_message_reports from anon,authenticated;

grant select on public.community_direct_conversations to authenticated;
grant insert(user_low_id,user_high_id,requested_by)
  on public.community_direct_conversations to authenticated;
grant update(status) on public.community_direct_conversations to authenticated;

grant select on public.community_direct_messages to authenticated;
grant insert(conversation_id,sender_id,body)
  on public.community_direct_messages to authenticated;

grant select,insert on public.community_direct_conversation_state to authenticated;
grant update on public.community_direct_conversation_state to authenticated;

grant select,insert on public.community_direct_message_reports to authenticated;
grant update(status) on public.community_direct_message_reports to authenticated;

drop policy if exists "direct conversation participants read their conversations"
  on public.community_direct_conversations;
create policy "direct conversation participants read their conversations"
on public.community_direct_conversations for select to authenticated
using (user_low_id=(select auth.uid()) or user_high_id=(select auth.uid()));

drop policy if exists "members create a direct message request"
  on public.community_direct_conversations;
create policy "members create a direct message request"
on public.community_direct_conversations for insert to authenticated
with check (
  requested_by=(select auth.uid())
  and (user_low_id=(select auth.uid()) or user_high_id=(select auth.uid()))
  and exists(select 1 from public.community_profiles p
    where p.id=case when user_low_id=(select auth.uid()) then user_high_id else user_low_id end)
  and exists(select 1 from public.community_follows f
    where f.follower_id=(select auth.uid())
      and f.followed_id=case when user_low_id=(select auth.uid()) then user_high_id else user_low_id end)
  and exists(select 1 from public.community_follows f
    where f.follower_id=case when user_low_id=(select auth.uid()) then user_high_id else user_low_id end
      and f.followed_id=(select auth.uid()))
  and not exists(select 1 from public.community_blocks b
    where (b.blocker_id=user_low_id and b.blocked_id=user_high_id)
       or (b.blocker_id=user_high_id and b.blocked_id=user_low_id))
);

drop policy if exists "recipient responds to a pending direct request"
  on public.community_direct_conversations;
create policy "recipient responds to a pending direct request"
on public.community_direct_conversations for update to authenticated
using (
  status='pending'
  and (user_low_id=(select auth.uid()) or user_high_id=(select auth.uid()))
  and requested_by<>(select auth.uid())
)
with check (
  status in ('accepted','declined')
  and (user_low_id=(select auth.uid()) or user_high_id=(select auth.uid()))
  and requested_by<>(select auth.uid())
);

drop policy if exists "direct message participants read messages"
  on public.community_direct_messages;
create policy "direct message participants and assigned moderators read messages"
on public.community_direct_messages for select to authenticated
using (
  exists(
    select 1 from public.community_direct_conversations c
    where c.id=conversation_id
      and (c.user_low_id=(select auth.uid()) or c.user_high_id=(select auth.uid()))
  )
  or (
    (select public.is_community_moderator())
    and exists(select 1 from public.community_direct_message_reports r
      where r.message_id=community_direct_messages.id)
  )
);

drop policy if exists "members send messages in accepted conversations or one request"
  on public.community_direct_messages;
create policy "members send messages in accepted conversations or one request"
on public.community_direct_messages for insert to authenticated
with check (
  sender_id=(select auth.uid())
  and exists(
    select 1 from public.community_direct_conversations c
    where c.id=conversation_id
      and (c.user_low_id=(select auth.uid()) or c.user_high_id=(select auth.uid()))
      and not exists(select 1 from public.community_blocks b
        where (b.blocker_id=c.user_low_id and b.blocked_id=c.user_high_id)
           or (b.blocker_id=c.user_high_id and b.blocked_id=c.user_low_id))
      and (
        c.status='accepted'
        or (c.status='pending' and c.requested_by=(select auth.uid())
          and not exists(select 1 from public.community_direct_messages m
            where m.conversation_id=c.id))
      )
  )
);

drop policy if exists "members read their own conversation state"
  on public.community_direct_conversation_state;
create policy "members read their own conversation state"
on public.community_direct_conversation_state for select to authenticated
using (
  user_id=(select auth.uid())
  and exists(select 1 from public.community_direct_conversations c
    where c.id=conversation_id
      and (c.user_low_id=(select auth.uid()) or c.user_high_id=(select auth.uid())))
);

drop policy if exists "members create their own conversation state"
  on public.community_direct_conversation_state;
create policy "members create their own conversation state"
on public.community_direct_conversation_state for insert to authenticated
with check (
  user_id=(select auth.uid())
  and exists(select 1 from public.community_direct_conversations c
    where c.id=conversation_id
      and (c.user_low_id=(select auth.uid()) or c.user_high_id=(select auth.uid())))
);

drop policy if exists "members update their own conversation state"
  on public.community_direct_conversation_state;
create policy "members update their own conversation state"
on public.community_direct_conversation_state for update to authenticated
using (
  user_id=(select auth.uid())
  and exists(select 1 from public.community_direct_conversations c
    where c.id=conversation_id
      and (c.user_low_id=(select auth.uid()) or c.user_high_id=(select auth.uid())))
)
with check (
  user_id=(select auth.uid())
  and exists(select 1 from public.community_direct_conversations c
    where c.id=conversation_id
      and (c.user_low_id=(select auth.uid()) or c.user_high_id=(select auth.uid())))
);

drop policy if exists "members read their own message reports and moderators review"
  on public.community_direct_message_reports;
create policy "members read their own message reports and moderators review"
on public.community_direct_message_reports for select to authenticated
using (reporter_id=(select auth.uid()) or (select public.is_community_moderator()));

drop policy if exists "moderators update direct message reports"
  on public.community_direct_message_reports;
create policy "moderators update direct message reports"
on public.community_direct_message_reports for update to authenticated
using ((select public.is_community_moderator()))
with check ((select public.is_community_moderator()));

drop policy if exists "members report messages in their conversations"
  on public.community_direct_message_reports;
create policy "members report messages in their conversations"
on public.community_direct_message_reports for insert to authenticated
with check (
  reporter_id=(select auth.uid())
  and exists(select 1 from public.community_direct_messages m
    join public.community_direct_conversations c on c.id=m.conversation_id
    where m.id=message_id
      and (c.user_low_id=(select auth.uid()) or c.user_high_id=(select auth.uid())))
);

create or replace function public.community_direct_conversation_guard()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  request_count integer;
begin
  if tg_op='INSERT' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(new.requested_by::text,0));
    if exists(select 1 from public.community_blocks b
      where (b.blocker_id=new.user_low_id and b.blocked_id=new.user_high_id)
         or (b.blocker_id=new.user_high_id and b.blocked_id=new.user_low_id)) then
      raise exception 'This member is not available for messaging.'
        using errcode='P0001';
    end if;
    if not exists(select 1 from public.community_follows f
      where f.follower_id=new.requested_by
        and f.followed_id=case when new.user_low_id=new.requested_by then new.user_high_id else new.user_low_id end)
       or not exists(select 1 from public.community_follows f
      where f.follower_id=case when new.user_low_id=new.requested_by then new.user_high_id else new.user_low_id end
        and f.followed_id=new.requested_by) then
      raise exception 'Direct messaging is available only between mutual followers.'
        using errcode='P0001';
    end if;
    select count(*) into request_count
      from public.community_direct_conversations c
      where c.requested_by=new.requested_by
        and c.created_at>now()-interval '24 hours';
    if request_count>=8 then
      raise exception 'Daily message-request limit reached. Try again tomorrow.'
        using errcode='P0001';
    end if;
  elsif tg_op='UPDATE' then
    if old.status<>'pending' or new.status not in ('accepted','declined') then
      raise exception 'This message request can no longer be changed.'
        using errcode='P0001';
    end if;
    if new.status='accepted' then new.accepted_at:=now(); end if;
    new.updated_at:=now();
  end if;
  return new;
end;
$$;
revoke all on function public.community_direct_conversation_guard() from public,anon,authenticated;

drop trigger if exists community_direct_conversation_guard_trigger
  on public.community_direct_conversations;
create trigger community_direct_conversation_guard_trigger
before insert or update of status on public.community_direct_conversations
for each row execute function public.community_direct_conversation_guard();

create or replace function public.community_direct_message_guard()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  conversation_row public.community_direct_conversations%rowtype;
  recent_count integer;
  message_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.sender_id::text,1));

  select * into conversation_row
    from public.community_direct_conversations c
    where c.id=new.conversation_id for update;
  if not found then
    raise exception 'Conversation not found.' using errcode='P0001';
  end if;
  if new.sender_id<>(select auth.uid())
     or (new.sender_id<>conversation_row.user_low_id
       and new.sender_id<>conversation_row.user_high_id) then
    raise exception 'You cannot send messages in this conversation.'
      using errcode='42501';
  end if;
  if exists(select 1 from public.community_blocks b
    where (b.blocker_id=conversation_row.user_low_id and b.blocked_id=conversation_row.user_high_id)
       or (b.blocker_id=conversation_row.user_high_id and b.blocked_id=conversation_row.user_low_id)) then
    raise exception 'Messaging is unavailable for this conversation.'
      using errcode='P0001';
  end if;

  if conversation_row.status='pending' then
    select count(*) into message_count from public.community_direct_messages m
      where m.conversation_id=new.conversation_id;
    if conversation_row.requested_by<>new.sender_id or message_count>0
       or char_length(btrim(new.body))>500 then
      raise exception 'Only one short introductory message is allowed until the request is accepted.'
        using errcode='P0001';
    end if;
  elsif conversation_row.status='accepted' then
    select count(*) into recent_count from public.community_direct_messages m
      where m.sender_id=new.sender_id
        and m.created_at>now()-interval '5 minutes';
    if recent_count>=30 then
      raise exception 'Message rate limit reached. Please slow down.'
        using errcode='P0001';
    end if;
  else
    raise exception 'This conversation is not open.'
      using errcode='P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.community_direct_message_guard() from public,anon,authenticated;

drop trigger if exists community_direct_message_guard_trigger
  on public.community_direct_messages;
create trigger community_direct_message_guard_trigger
before insert on public.community_direct_messages
for each row execute function public.community_direct_message_guard();

create or replace function public.community_direct_message_after_insert()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  update public.community_direct_conversations
    set last_message_at=new.created_at,updated_at=now()
    where id=new.conversation_id;
  return new;
end;
$$;
revoke all on function public.community_direct_message_after_insert() from public,anon,authenticated;

drop trigger if exists community_direct_message_after_insert_trigger
  on public.community_direct_messages;
create trigger community_direct_message_after_insert_trigger
after insert on public.community_direct_messages
for each row execute function public.community_direct_message_after_insert();

create or replace function public.community_direct_conversation_state_seed()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  insert into public.community_direct_conversation_state(conversation_id,user_id)
    values(new.id,new.user_low_id),(new.id,new.user_high_id)
    on conflict(conversation_id,user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.community_direct_conversation_state_seed() from public,anon,authenticated;

drop trigger if exists community_direct_conversation_state_seed_trigger
  on public.community_direct_conversations;
create trigger community_direct_conversation_state_seed_trigger
after insert on public.community_direct_conversations
for each row execute function public.community_direct_conversation_state_seed();

-- Prevent browser clients from invoking internal trigger functions directly.
