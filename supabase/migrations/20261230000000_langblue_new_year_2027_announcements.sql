create table if not exists public.user_announcement_dismissals (
  user_id uuid not null references auth.users(id) on delete cascade,
  announcement_key text not null,
  dismissed_at timestamptz not null default now(),
  primary key (user_id, announcement_key)
);
alter table public.user_announcement_dismissals enable row level security;
drop policy if exists "Users can read own announcement dismissals" on public.user_announcement_dismissals;
create policy "Users can read own announcement dismissals"
on public.user_announcement_dismissals for select to authenticated
using (auth.uid() = user_id);
drop policy if exists "Users can dismiss own announcements" on public.user_announcement_dismissals;
create policy "Users can dismiss own announcements"
on public.user_announcement_dismissals for insert to authenticated
with check (auth.uid() = user_id);
