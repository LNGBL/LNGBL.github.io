-- Keep direct client reads strictly scoped to the requesting member.
-- Admin access is exclusively mediated by the authenticated Edge Function.
drop policy if exists community_membership_orders_participant_read on public.community_membership_orders;
create policy community_membership_orders_owner_read on public.community_membership_orders
for select to authenticated using (requester_user_id = (select auth.uid()));
drop policy if exists community_membership_messages_participant_read on public.community_membership_messages;
create policy community_membership_messages_owner_read on public.community_membership_messages
for select to authenticated using (
 exists (
  select 1 from public.community_membership_orders o
  where o.id=order_id and o.requester_user_id=(select auth.uid())
 )
);
