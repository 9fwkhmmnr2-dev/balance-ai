create table if not exists public.finance_organizer_recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  event_type text not null check (event_type in ('expense','income')),
  amount numeric(18,2) not null check (amount > 0),
  currency text not null default 'ARS' check (char_length(currency) between 3 and 8),
  category text not null default 'General',
  frequency text not null check (frequency in ('weekly','biweekly','monthly','yearly')),
  start_date date not null,
  end_date date,
  next_due_date date not null,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_recurring_dates_check check (end_date is null or end_date >= start_date)
);

create index if not exists finance_organizer_recurring_user_active_idx
  on public.finance_organizer_recurring_rules (user_id, is_active, next_due_date);

alter table public.finance_organizer_calendar_events
  add column if not exists recurrence_rule_id uuid
  references public.finance_organizer_recurring_rules(id) on delete set null;

create unique index if not exists finance_organizer_calendar_recurring_occurrence_uidx
  on public.finance_organizer_calendar_events (recurrence_rule_id, due_date)
  where recurrence_rule_id is not null;

alter table public.finance_organizer_recurring_rules enable row level security;

drop policy if exists "Users can read their organizer recurring rules" on public.finance_organizer_recurring_rules;
create policy "Users can read their organizer recurring rules"
  on public.finance_organizer_recurring_rules for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their organizer recurring rules" on public.finance_organizer_recurring_rules;
create policy "Users can create their organizer recurring rules"
  on public.finance_organizer_recurring_rules for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their organizer recurring rules" on public.finance_organizer_recurring_rules;
create policy "Users can update their organizer recurring rules"
  on public.finance_organizer_recurring_rules for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their organizer recurring rules" on public.finance_organizer_recurring_rules;
create policy "Users can delete their organizer recurring rules"
  on public.finance_organizer_recurring_rules for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.finance_organizer_recurring_rules to authenticated;
