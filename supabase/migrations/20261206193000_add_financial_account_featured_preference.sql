alter table public.financial_accounts
  add column if not exists is_featured boolean null default null;

comment on column public.financial_accounts.is_featured is
  'NULL = selección automática por saldo convertido a la moneda del perfil; TRUE = destacada manualmente; FALSE = excluida manualmente.';
