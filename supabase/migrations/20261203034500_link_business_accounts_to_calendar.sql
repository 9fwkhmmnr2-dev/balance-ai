alter table public.finance_organizer_business_accounts
  add column calendar_event_id uuid references public.finance_organizer_calendar_events(id) on delete set null;
create index finance_organizer_business_accounts_calendar_event_idx
  on public.finance_organizer_business_accounts(calendar_event_id)
  where calendar_event_id is not null;