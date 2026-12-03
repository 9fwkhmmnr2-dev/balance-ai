create table if not exists public.finance_organizer_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dashboard_widgets text[] not null default array['calendar', 'budgets', 'work', 'recurrences', 'overview']::text[],
  hidden_widgets text[] not null default array[]::text[],
  is_customized boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_widgets_valid check (
    dashboard_widgets <@ array['calendar', 'budgets', 'work', 'recurrences', 'overview']::text[]
    and hidden_widgets <@ array['calendar', 'budgets', 'work', 'recurrences', 'overview']::text[]
  )
);

alter table public.finance_organizer_preferences enable row level security;

create policy "Users can read their organizer preferences"
  on public.finance_organizer_preferences
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their organizer preferences"
  on public.finance_organizer_preferences
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their organizer preferences"
  on public.finance_organizer_preferences
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update on public.finance_organizer_preferences to authenticated;
