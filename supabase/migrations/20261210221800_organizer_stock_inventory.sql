create table if not exists public.finance_organizer_stock_products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.finance_organizer_workspaces(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 140),
  brand text,
  category text,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_organizer_stock_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.finance_organizer_stock_products(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.finance_organizer_workspaces(id) on delete cascade,
  model text,
  color text,
  size text,
  sku text,
  quantity integer not null default 0 check (quantity >= 0),
  average_cost numeric(18,4) not null default 0 check (average_cost >= 0),
  sale_price numeric(18,4) not null default 0 check (sale_price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_organizer_stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.finance_organizer_stock_products(id) on delete cascade,
  variant_id uuid not null references public.finance_organizer_stock_variants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.finance_organizer_workspaces(id) on delete cascade,
  movement_type text not null check (movement_type in ('purchase','sale','return','adjustment')),
  quantity integer not null check (quantity > 0),
  unit_cost numeric(18,4) not null default 0 check (unit_cost >= 0),
  unit_price numeric(18,4) not null default 0 check (unit_price >= 0),
  total_amount numeric(18,4) not null default 0 check (total_amount >= 0),
  amount_paid numeric(18,4) not null default 0 check (amount_paid >= 0),
  payment_status text not null default 'paid' check (payment_status in ('paid','partial','pending','not_applicable')),
  movement_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now(),
  constraint stock_amount_paid_lte_total check (amount_paid <= total_amount)
);

create index if not exists organizer_stock_products_workspace_idx on public.finance_organizer_stock_products(user_id, workspace_id, status);
create index if not exists organizer_stock_variants_product_idx on public.finance_organizer_stock_variants(product_id);
create index if not exists organizer_stock_movements_workspace_date_idx on public.finance_organizer_stock_movements(user_id, workspace_id, movement_date desc);

alter table public.finance_organizer_stock_products enable row level security;
alter table public.finance_organizer_stock_variants enable row level security;
alter table public.finance_organizer_stock_movements enable row level security;

drop policy if exists "Users manage own organizer stock products" on public.finance_organizer_stock_products;
create policy "Users manage own organizer stock products" on public.finance_organizer_stock_products
  for all to authenticated using (user_id = auth.uid()) with check (
    user_id = auth.uid() and exists (
      select 1 from public.finance_organizer_workspaces w
      where w.id = workspace_id and w.user_id = auth.uid() and w.workspace_type = 'business'
      and w.business_profile in ('venture','company')
    )
  );

drop policy if exists "Users manage own organizer stock variants" on public.finance_organizer_stock_variants;
create policy "Users manage own organizer stock variants" on public.finance_organizer_stock_variants
  for all to authenticated using (user_id = auth.uid()) with check (
    user_id = auth.uid() and exists (
      select 1 from public.finance_organizer_workspaces w
      where w.id = workspace_id and w.user_id = auth.uid() and w.workspace_type = 'business'
      and w.business_profile in ('venture','company')
    )
  );

drop policy if exists "Users manage own organizer stock movements" on public.finance_organizer_stock_movements;
create policy "Users manage own organizer stock movements" on public.finance_organizer_stock_movements
  for all to authenticated using (user_id = auth.uid()) with check (
    user_id = auth.uid() and exists (
      select 1 from public.finance_organizer_workspaces w
      where w.id = workspace_id and w.user_id = auth.uid() and w.workspace_type = 'business'
      and w.business_profile in ('venture','company')
    )
  );

create or replace function public.apply_organizer_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quantity integer;
  v_average_cost numeric(18,4);
  v_next_quantity integer;
begin
  select quantity, average_cost into v_quantity, v_average_cost
  from public.finance_organizer_stock_variants
  where id = new.variant_id and product_id = new.product_id
    and workspace_id = new.workspace_id and user_id = new.user_id
  for update;

  if not found then raise exception 'Stock variant not found'; end if;

  if new.movement_type = 'sale' then
    if v_quantity < new.quantity then raise exception 'Insufficient stock'; end if;
    v_next_quantity := v_quantity - new.quantity;
  elsif new.movement_type = 'purchase' or new.movement_type = 'return' then
    v_next_quantity := v_quantity + new.quantity;
    if new.movement_type = 'purchase' then
      new.unit_cost := coalesce(new.unit_cost, 0);
      if v_next_quantity > 0 then
        new.unit_cost := new.unit_cost;
        update public.finance_organizer_stock_variants
        set average_cost = ((v_quantity * v_average_cost) + (new.quantity * new.unit_cost)) / v_next_quantity,
            quantity = v_next_quantity, updated_at = now()
        where id = new.variant_id;
      end if;
      return new;
    end if;
  else
    v_next_quantity := v_quantity + new.quantity;
    if v_next_quantity < 0 then raise exception 'Stock cannot be negative'; end if;
  end if;

  update public.finance_organizer_stock_variants
  set quantity = v_next_quantity, updated_at = now()
  where id = new.variant_id;
  return new;
end;
$$;

drop trigger if exists organizer_stock_movement_apply on public.finance_organizer_stock_movements;
create trigger organizer_stock_movement_apply
before insert on public.finance_organizer_stock_movements
for each row execute function public.apply_organizer_stock_movement();

grant select, insert, update, delete on public.finance_organizer_stock_products to authenticated;
grant select, insert, update, delete on public.finance_organizer_stock_variants to authenticated;
grant select, insert, update, delete on public.finance_organizer_stock_movements to authenticated;
