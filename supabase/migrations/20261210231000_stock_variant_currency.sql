alter table public.finance_organizer_stock_variants
  add column if not exists currency text not null default 'ARS';
alter table public.finance_organizer_stock_variants
  drop constraint if exists finance_organizer_stock_variants_currency_check;
alter table public.finance_organizer_stock_variants
  add constraint finance_organizer_stock_variants_currency_check check (currency ~ '^[A-Z]{3}$');