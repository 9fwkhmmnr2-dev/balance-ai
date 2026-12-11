-- Connect Stock purchases/sales to account movements through traceable settlements.
alter table public.finance_organizer_stock_movements
  add column if not exists currency text not null default 'ARS';
alter table public.finance_organizer_stock_movements
  drop constraint if exists finance_organizer_stock_movements_currency_check;
alter table public.finance_organizer_stock_movements
  add constraint finance_organizer_stock_movements_currency_check check (currency ~ '^[A-Z]{3}$');

create table if not exists public.finance_organizer_stock_settlements (
  id uuid primary key default gen_random_uuid(),
  stock_movement_id uuid not null references public.finance_organizer_stock_movements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.finance_organizer_workspaces(id) on delete cascade,
  account_id uuid not null references public.financial_accounts(id) on delete restrict,
  settlement_type text not null check (settlement_type in ('income','expense')),
  amount numeric(20,4) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  settlement_date date not null default current_date,
  notes text,
  linked_movement_id uuid references public.movements(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists organizer_stock_settlements_stock_movement_idx on public.finance_organizer_stock_settlements(stock_movement_id, settlement_date desc);
create unique index if not exists organizer_stock_settlements_linked_movement_uidx on public.finance_organizer_stock_settlements(linked_movement_id) where linked_movement_id is not null;

alter table public.finance_organizer_stock_settlements enable row level security;
drop policy if exists "Users manage own stock settlements" on public.finance_organizer_stock_settlements;
create policy "Users view own stock settlements" on public.finance_organizer_stock_settlements for select to authenticated using (user_id = auth.uid());
create policy "Users add own stock settlements" on public.finance_organizer_stock_settlements for insert to authenticated with check (
  user_id = auth.uid()
  and exists (select 1 from public.finance_organizer_stock_movements sm where sm.id = stock_movement_id and sm.user_id = auth.uid() and sm.workspace_id = finance_organizer_stock_settlements.workspace_id)
  and exists (select 1 from public.financial_accounts a where a.id = account_id and a.user_id = auth.uid() and a.is_archived = false and a.currency = finance_organizer_stock_settlements.currency)
);
grant select, insert on public.finance_organizer_stock_settlements to authenticated;

alter table public.movements add column if not exists source_stock_settlement_id uuid references public.finance_organizer_stock_settlements(id) on delete set null;
create unique index if not exists movements_source_stock_settlement_uidx on public.movements(source_stock_settlement_id) where source_stock_settlement_id is not null;

create or replace function public.sync_organizer_stock_settlement()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  v_stock public.finance_organizer_stock_movements%rowtype;
  v_product public.finance_organizer_stock_products%rowtype;
  v_variant public.finance_organizer_stock_variants%rowtype;
  v_account public.financial_accounts%rowtype;
  v_movement_id uuid;
  v_total_paid numeric(20,4);
  v_description text;
begin
  select * into v_stock from public.finance_organizer_stock_movements
  where id = new.stock_movement_id and user_id = new.user_id and workspace_id = new.workspace_id for update;
  if not found then raise exception 'La operación de Stock no existe en este espacio.'; end if;
  select * into v_account from public.financial_accounts where id = new.account_id and user_id = new.user_id and is_archived = false;
  if not found then raise exception 'Elegí una cuenta activa propia.'; end if;
  if v_account.currency <> new.currency or v_stock.currency <> new.currency then raise exception 'La moneda de la cuenta debe coincidir con la operación de Stock.'; end if;
  if (v_stock.movement_type = 'sale' and new.settlement_type <> 'income') or (v_stock.movement_type = 'purchase' and new.settlement_type <> 'expense') then
    raise exception 'El tipo de cobro o pago no coincide con la operación de Stock.';
  end if;
  if v_stock.movement_type not in ('sale','purchase') then raise exception 'Solo las ventas y compras generan cobros o pagos.'; end if;
  select coalesce(sum(amount),0) + new.amount into v_total_paid from public.finance_organizer_stock_settlements where stock_movement_id = new.stock_movement_id;
  if v_total_paid > v_stock.total_amount then raise exception 'El total cobrado o pagado supera el importe de la operación.'; end if;
  select * into v_product from public.finance_organizer_stock_products where id = v_stock.product_id;
  select * into v_variant from public.finance_organizer_stock_variants where id = v_stock.variant_id;
  v_description := case when v_stock.movement_type = 'sale' then 'Venta de stock: ' else 'Compra de stock: ' end
    || v_product.name || ' · ' || coalesce(nullif(concat_ws(' · ',v_variant.model,v_variant.color,case when v_variant.size is not null then 'Talle '||v_variant.size end),''),'variante')
    || case when v_total_paid < v_stock.total_amount then ' (pago parcial)' else '' end;
  insert into public.movements(user_id,description,type,amount,currency,category,movement_date,account_id,workspace_id,source_stock_settlement_id)
  values(new.user_id,v_description,new.settlement_type,new.amount,new.currency,
    case when new.settlement_type='income' then 'Ventas' else 'Compras de mercadería' end,
    new.settlement_date,new.account_id,new.workspace_id,new.id)
  returning id into v_movement_id;
  new.linked_movement_id := v_movement_id;
  update public.finance_organizer_stock_movements set amount_paid=v_total_paid,
    payment_status=case when v_total_paid >= total_amount then 'paid' when v_total_paid > 0 then 'partial' else 'pending' end
  where id=new.stock_movement_id;
  return new;
end;
$$;
drop trigger if exists organizer_stock_settlement_sync on public.finance_organizer_stock_settlements;
create trigger organizer_stock_settlement_sync before insert on public.finance_organizer_stock_settlements for each row execute function public.sync_organizer_stock_settlement();

drop trigger if exists prevent_delete_linked_stock_movement_trigger on public.movements;
create or replace function public.sync_stock_settlement_after_movement_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_stock_movement_id uuid;
  v_total_paid numeric(20,4);
  v_stock_total numeric(20,4);
begin
  if old.source_stock_settlement_id is null then return old; end if;
  select stock_movement_id into v_stock_movement_id
  from public.finance_organizer_stock_settlements
  where id = old.source_stock_settlement_id;
  if v_stock_movement_id is null then return old; end if;
  delete from public.finance_organizer_stock_settlements where id = old.source_stock_settlement_id;
  select coalesce(sum(amount),0) into v_total_paid
  from public.finance_organizer_stock_settlements where stock_movement_id = v_stock_movement_id;
  select total_amount into v_stock_total from public.finance_organizer_stock_movements where id = v_stock_movement_id;
  update public.finance_organizer_stock_movements
  set amount_paid = v_total_paid,
      payment_status = case when v_total_paid >= v_stock_total then 'paid' when v_total_paid > 0 then 'partial' else 'pending' end
  where id = v_stock_movement_id;
  return old;
end;
$$;
revoke execute on function public.sync_stock_settlement_after_movement_delete() from public, anon, authenticated;
drop trigger if exists sync_stock_settlement_after_movement_delete_trigger on public.movements;
create trigger sync_stock_settlement_after_movement_delete_trigger
after delete on public.movements
for each row execute function public.sync_stock_settlement_after_movement_delete();
