create table public.finance_organizer_suppliers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  name text not null,
  email text,
  phone text,
  category text not null default 'General',
  notes text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_suppliers_name_check
    check (char_length(btrim(name)) between 1 and 120),
  constraint finance_organizer_suppliers_status_check
    check (status in ('active', 'archived')),
  constraint finance_organizer_suppliers_id_user_workspace_unique
    unique (id, user_id, workspace_id),
  constraint finance_organizer_suppliers_workspace_user_fk
    foreign key (workspace_id, user_id)
    references public.finance_organizer_workspaces (id, user_id)
    on delete restrict
);

create index finance_organizer_suppliers_workspace_status_idx
  on public.finance_organizer_suppliers (user_id, workspace_id, status, name);

alter table public.finance_organizer_suppliers enable row level security;

create policy "Business suppliers are viewable by owner"
  on public.finance_organizer_suppliers for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Business suppliers are insertable by owner"
  on public.finance_organizer_suppliers for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Business suppliers are updatable by owner"
  on public.finance_organizer_suppliers for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Business suppliers are deletable by owner"
  on public.finance_organizer_suppliers for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.finance_organizer_suppliers to authenticated;

alter table public.finance_organizer_business_movements
  alter column organizer_project_id drop not null,
  add column organizer_client_id uuid,
  add column organizer_supplier_id uuid;

alter table public.finance_organizer_business_movements
  add constraint finance_organizer_business_movements_client_workspace_fk
    foreign key (organizer_client_id, user_id, workspace_id)
    references public.finance_organizer_clients (id, user_id, workspace_id)
    on delete restrict,
  add constraint finance_organizer_business_movements_supplier_workspace_fk
    foreign key (organizer_supplier_id, user_id, workspace_id)
    references public.finance_organizer_suppliers (id, user_id, workspace_id)
    on delete restrict,
  add constraint finance_organizer_business_movements_counterparty_type_check
    check (
      (organizer_client_id is null or type = 'income')
      and (organizer_supplier_id is null or type = 'expense')
      and not (organizer_client_id is not null and organizer_supplier_id is not null)
    );

create index finance_organizer_business_movements_supplier_idx
  on public.finance_organizer_business_movements (organizer_supplier_id, movement_date desc)
  where organizer_supplier_id is not null;
create index finance_organizer_business_movements_client_idx
  on public.finance_organizer_business_movements (organizer_client_id, movement_date desc)
  where organizer_client_id is not null;

create or replace function public.finance_organizer_enforce_supplier_limit()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  subscription_plan text;
  subscription_status text;
  subscription_expires_at timestamptz;
  has_plus boolean := false;
  current_count integer := 0;
begin
  select plan, status, expires_at
    into subscription_plan, subscription_status, subscription_expires_at
  from public.user_plan_subscriptions
  where user_id = new.user_id;

  has_plus := subscription_plan = 'premium'
    and (
      subscription_status = 'active'
      or (subscription_status = 'cancelled' and subscription_expires_at is not null and subscription_expires_at > now())
    )
    and (subscription_expires_at is null or subscription_expires_at > now());

  if has_plus then
    return new;
  end if;

  select count(*) into current_count
  from public.finance_organizer_suppliers
  where user_id = new.user_id
    and workspace_id = new.workspace_id
    and status = 'active'
    and id <> new.id;

  if current_count >= 5 and new.status = 'active' then
    raise exception 'ORGANIZER_FREE_LIMIT: active_suppliers';
  end if;

  return new;
end;
$$;

create trigger finance_organizer_suppliers_free_limit
  before insert or update of status, workspace_id
  on public.finance_organizer_suppliers
  for each row execute function public.finance_organizer_enforce_supplier_limit();
