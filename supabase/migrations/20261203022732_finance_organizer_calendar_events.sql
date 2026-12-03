create table if not exists public.finance_organizer_calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  event_type text not null check (event_type in ('expense', 'income')),
  amount numeric(18,2) not null check (amount > 0),
  currency text not null default 'ARS' check (char_length(currency) between 3 and 8),
  category text not null default 'General',
  due_date date not null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled')),
  notes text,
  completed_at timestamptz,
  linked_movement_id uuid references public.movements(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists finance_organizer_calendar_user_date_idx
  on public.finance_organizer_calendar_events (user_id, due_date);

alter table public.finance_organizer_calendar_events enable row level security;

create policy "Users can read their organizer calendar events"
  on public.finance_organizer_calendar_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their organizer calendar events"
  on public.finance_organizer_calendar_events
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their organizer calendar events"
  on public.finance_organizer_calendar_events
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their organizer calendar events"
  on public.finance_organizer_calendar_events
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.finance_organizer_calendar_events to authenticated;
