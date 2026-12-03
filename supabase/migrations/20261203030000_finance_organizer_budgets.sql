create table if not exists public.finance_organizer_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  month_start date not null,
  category text not null check (char_length(btrim(category)) between 1 and 80),
  amount_limit numeric(18,2) not null check (amount_limit > 0),
  currency text not null default 'ARS' check (char_length(currency) between 3 and 8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, month_start, category, currency)
);
create index if not exists finance_organizer_budgets_user_month_idx
  on public.finance_organizer_budgets (user_id, month_start);
alter table public.finance_organizer_budgets enable row level security;
create policy "Users can view their organizer budgets"
  on public.finance_organizer_budgets for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can create their organizer budgets"
  on public.finance_organizer_budgets for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update their organizer budgets"
  on public.finance_organizer_budgets for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete their organizer budgets"
  on public.finance_organizer_budgets for delete to authenticated
  using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.finance_organizer_budgets to authenticated;