-- Preserve historical same-currency transfers while adding cross-currency amounts and quote metadata.
alter table public.account_transfers
  add column if not exists to_amount numeric(20,8),
  add column if not exists to_currency text,
  add column if not exists exchange_rate numeric(24,12),
  add column if not exists quote_source text,
  add column if not exists quote_updated_at timestamptz,
  add column if not exists fee_amount numeric(20,8),
  add column if not exists fee_currency text;

update public.account_transfers
set to_amount = coalesce(to_amount, amount),
    to_currency = coalesce(to_currency, currency),
    exchange_rate = coalesce(exchange_rate, 1),
    fee_amount = coalesce(fee_amount, 0),
    fee_currency = coalesce(fee_currency, currency);

alter table public.account_transfers
  alter column to_amount set not null,
  alter column to_currency set not null,
  alter column exchange_rate set not null,
  alter column fee_amount set not null;

alter table public.account_transfers drop constraint if exists account_transfers_currency_check;
alter table public.account_transfers
  add constraint account_transfers_currency_check
    check (currency ~ '^[A-Z]{3}$' and currency not in ('XAU','XAG','XPT','XPD','XDR')),
  add constraint account_transfers_to_currency_check
    check (to_currency ~ '^[A-Z]{3}$' and to_currency not in ('XAU','XAG','XPT','XPD','XDR')),
  add constraint account_transfers_to_amount_check check (to_amount > 0),
  add constraint account_transfers_exchange_rate_check check (exchange_rate > 0),
  add constraint account_transfers_fee_amount_check check (fee_amount >= 0);

create or replace function public.create_multi_currency_account_transfer(
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount numeric,
  p_to_amount numeric,
  p_exchange_rate numeric,
  p_quote_source text default null,
  p_quote_updated_at timestamptz default null,
  p_fee_amount numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user_id uuid := auth.uid();
  v_from public.financial_accounts%rowtype;
  v_to public.financial_accounts%rowtype;
  v_balance numeric;
  v_transfer_id uuid;
begin
  if v_user_id is null then
    raise exception 'Iniciá sesión para registrar una transferencia.';
  end if;
  if p_from_account_id is null or p_to_account_id is null or p_from_account_id = p_to_account_id then
    raise exception 'Elegí dos cuentas diferentes.';
  end if;
  if p_amount is null or p_amount <= 0 or p_to_amount is null or p_to_amount <= 0 then
    raise exception 'Ingresá importes válidos.';
  end if;
  if p_exchange_rate is null or p_exchange_rate <= 0 then
    raise exception 'La cotización debe ser mayor que cero.';
  end if;
  if p_fee_amount is null or p_fee_amount < 0 then
    raise exception 'La comisión no puede ser negativa.';
  end if;
  if round(p_amount, 8) <> p_amount or round(p_to_amount, 8) <> p_to_amount
     or round(p_fee_amount, 8) <> p_fee_amount then
    raise exception 'Los importes admiten hasta ocho decimales.';
  end if;

  perform 1
  from public.financial_accounts
  where id in (p_from_account_id, p_to_account_id)
    and user_id = v_user_id
  order by id
  for update;

  select * into v_from
  from public.financial_accounts
  where id = p_from_account_id and user_id = v_user_id;
  if not found then raise exception 'La cuenta de origen no está disponible.'; end if;

  select * into v_to
  from public.financial_accounts
  where id = p_to_account_id and user_id = v_user_id;
  if not found then raise exception 'La cuenta de destino no está disponible.'; end if;

  if v_from.is_archived or v_to.is_archived then
    raise exception 'Solo podés transferir entre cuentas activas.';
  end if;

  if v_from.currency = v_to.currency then
    if abs(p_exchange_rate - 1) > 0.00000001 or abs(p_to_amount - p_amount) > 0.00000001 then
      raise exception 'Las cuentas con la misma moneda deben transferir el mismo importe.';
    end if;
  end if;

  select
    v_from.initial_balance
    + coalesce((select sum(case when m.type = 'income' then m.amount else -m.amount end)
      from public.movements m
      where m.account_id = v_from.id and m.user_id = v_user_id and m.voided_at is null), 0)
    + coalesce((select sum(t.to_amount) from public.account_transfers t
      where t.to_account_id = v_from.id and t.user_id = v_user_id), 0)
    - coalesce((select sum(t.amount + t.fee_amount) from public.account_transfers t
      where t.from_account_id = v_from.id and t.user_id = v_user_id), 0)
  into v_balance;

  if v_balance < p_amount + p_fee_amount then
    raise exception 'La cuenta de origen no tiene saldo suficiente para el importe y la comisión.';
  end if;

  insert into public.account_transfers (
    user_id, from_account_id, to_account_id, amount, currency,
    to_amount, to_currency, exchange_rate, quote_source, quote_updated_at,
    fee_amount, fee_currency
  ) values (
    v_user_id, v_from.id, v_to.id, p_amount, v_from.currency,
    p_to_amount, v_to.currency, p_exchange_rate,
    nullif(left(trim(coalesce(p_quote_source, '')), 120), ''),
    p_quote_updated_at, p_fee_amount, v_from.currency
  )
  returning id into v_transfer_id;

  return v_transfer_id;
end;
$function$;

-- Keep the legacy RPC signature compatible with same-currency callers.
create or replace function public.create_account_transfer(
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount numeric
)
returns uuid
language sql
security definer
set search_path = public, pg_temp
as $function$
  select public.create_multi_currency_account_transfer(
    p_from_account_id, p_to_account_id, p_amount, p_amount, 1, null, null, 0
  );
$function$;

revoke execute on function public.create_multi_currency_account_transfer(uuid, uuid, numeric, numeric, numeric, text, timestamptz, numeric) from public, anon;
grant execute on function public.create_multi_currency_account_transfer(uuid, uuid, numeric, numeric, numeric, text, timestamptz, numeric) to authenticated;
