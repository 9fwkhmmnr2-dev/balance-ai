create table public.finance_organizer_business_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  account_type text not null check (account_type in ('receivable','payable')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  reference text,
  amount numeric(18,2) not null check (amount > 0),
  currency text not null default 'ARS' check (char_length(currency) between 3 and 8),
  issue_date date not null default current_date,
  due_date date not null,
  category text not null default 'General',
  organizer_client_id uuid,
  organizer_supplier_id uuid,
  organizer_project_id uuid,
  notes text,
  status text not null default 'open' check (status in ('open','void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_business_accounts_id_user_workspace_unique unique (id,user_id,workspace_id),
  constraint finance_organizer_business_accounts_workspace_user_fk foreign key (workspace_id,user_id)
    references public.finance_organizer_workspaces(id,user_id) on delete restrict,
  constraint finance_organizer_business_accounts_client_workspace_fk foreign key (organizer_client_id,user_id,workspace_id)
    references public.finance_organizer_clients(id,user_id,workspace_id) on delete restrict,
  constraint finance_organizer_business_accounts_supplier_workspace_fk foreign key (organizer_supplier_id,user_id,workspace_id)
    references public.finance_organizer_suppliers(id,user_id,workspace_id) on delete restrict,
  constraint finance_organizer_business_accounts_project_workspace_fk foreign key (organizer_project_id,user_id,workspace_id)
    references public.finance_organizer_projects(id,user_id,workspace_id) on delete restrict,
  constraint finance_organizer_business_accounts_counterparty_check check (
    (account_type = 'receivable' and organizer_supplier_id is null)
    or (account_type = 'payable' and organizer_client_id is null)
  )
);
create index finance_organizer_business_accounts_workspace_due_idx on public.finance_organizer_business_accounts(user_id,workspace_id,due_date,status);
create index finance_organizer_business_accounts_client_idx on public.finance_organizer_business_accounts(organizer_client_id,user_id,workspace_id) where organizer_client_id is not null;
create index finance_organizer_business_accounts_supplier_idx on public.finance_organizer_business_accounts(organizer_supplier_id,user_id,workspace_id) where organizer_supplier_id is not null;
create index finance_organizer_business_accounts_project_idx on public.finance_organizer_business_accounts(organizer_project_id,user_id,workspace_id) where organizer_project_id is not null;
alter table public.finance_organizer_business_accounts enable row level security;
create policy "Business accounts are viewable by owner" on public.finance_organizer_business_accounts for select to authenticated using ((select auth.uid()) = user_id);
create policy "Business accounts are insertable by owner" on public.finance_organizer_business_accounts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Business accounts are updatable by owner" on public.finance_organizer_business_accounts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Business accounts are deletable by owner" on public.finance_organizer_business_accounts for delete to authenticated using ((select auth.uid()) = user_id);
grant select,insert,update,delete on public.finance_organizer_business_accounts to authenticated;
create table public.finance_organizer_business_account_payments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  amount numeric(18,2) not null check (amount > 0),
  payment_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now(),
  constraint finance_organizer_business_account_payments_account_fk foreign key (account_id,user_id,workspace_id)
    references public.finance_organizer_business_accounts(id,user_id,workspace_id) on delete cascade
);
create index finance_organizer_business_account_payments_account_idx on public.finance_organizer_business_account_payments(account_id,user_id,workspace_id,payment_date);
alter table public.finance_organizer_business_account_payments enable row level security;
create policy "Business account payments are viewable by owner" on public.finance_organizer_business_account_payments for select to authenticated using ((select auth.uid()) = user_id);
create policy "Business account payments are insertable by owner" on public.finance_organizer_business_account_payments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Business account payments are deletable by owner" on public.finance_organizer_business_account_payments for delete to authenticated using ((select auth.uid()) = user_id);
grant select,insert,delete on public.finance_organizer_business_account_payments to authenticated;
create trigger finance_organizer_business_accounts_workspace_guard before insert or update of workspace_id,user_id on public.finance_organizer_business_accounts for each row execute function public.finance_organizer_require_business_workspace();
create trigger finance_organizer_business_account_payments_workspace_guard before insert or update of workspace_id,user_id on public.finance_organizer_business_account_payments for each row execute function public.finance_organizer_require_business_workspace();
