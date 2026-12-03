alter table public.finance_organizer_business_accounts
  add constraint finance_organizer_business_accounts_dates_check
  check (due_date >= issue_date);
