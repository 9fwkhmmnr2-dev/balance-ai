create table if not exists public.finance_recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  event_type text not null check (event_type in ('income','expense')),
  amount numeric(18,2) not null check (amount > 0),
  currency text not null default 'ARS' check (char_length(currency) between 3 and 8),
  category text not null default 'General',
  frequency text not null check (frequency in ('weekly','biweekly','monthly','yearly')),
  start_date date not null default current_date,
  next_due_date date not null default current_date,
  end_date date,
  source_type text not null default 'manual' check (source_type in ('manual','profile_income','financial_commitment','imported')),
  source_id uuid,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_recurring_rules_dates_check check (end_date is null or end_date >= start_date)
);

create index if not exists finance_recurring_rules_user_active_due_idx
  on public.finance_recurring_rules (user_id, is_active, next_due_date);

create unique index if not exists finance_recurring_rules_source_uidx
  on public.finance_recurring_rules (user_id, source_type, source_id)
  where source_id is not null;

create table if not exists public.finance_recurring_rule_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  setup_status text not null default 'pending' check (setup_status in ('pending','configured','none')),
  updated_at timestamptz not null default now()
);

alter table public.finance_recurring_rules enable row level security;
alter table public.finance_recurring_rule_settings enable row level security;

drop policy if exists "Users manage their recurring rules" on public.finance_recurring_rules;
create policy "Users manage their recurring rules" on public.finance_recurring_rules
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their recurring rule settings" on public.finance_recurring_rule_settings;
create policy "Users manage their recurring rule settings" on public.finance_recurring_rule_settings
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.finance_recurring_rules to authenticated;
grant select, insert, update, delete on public.finance_recurring_rule_settings to authenticated;
