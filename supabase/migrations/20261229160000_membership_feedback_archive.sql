-- One-time member feedback archives completed Extended Access orders from the admin work queue.
-- The private thread remains readable by the member; it is closed, not hard-deleted.

alter table public.community_membership_orders
  add column if not exists feedback_rating text,
  add column if not exists feedback_at timestamptz;

do $constraint$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid='public.community_membership_orders'::regclass
      and conname='community_membership_feedback_rating_check'
  ) then
    alter table public.community_membership_orders
      add constraint community_membership_feedback_rating_check
      check (
        (feedback_rating is null and feedback_at is null)
        or
        (feedback_rating in ('like','dislike') and feedback_at is not null)
      );
  end if;
end;
$constraint$;

create index if not exists community_membership_feedback_queue_idx
  on public.community_membership_orders(order_stage,feedback_at)
  where order_stage='delivered' and feedback_at is null;
