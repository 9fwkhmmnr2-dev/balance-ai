create or replace function public.finance_organizer_validate_business_account_payment()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  account_amount numeric(18,2);
  account_status text;
  paid_total numeric(18,2);
begin
  select amount, status into account_amount, account_status
  from public.finance_organizer_business_accounts
  where id = new.account_id and user_id = new.user_id and workspace_id = new.workspace_id
  for update;
  if not found then raise exception 'ORGANIZER_ACCOUNT_NOT_FOUND'; end if;
  if account_status <> 'open' then raise exception 'ORGANIZER_ACCOUNT_CLOSED'; end if;
  select coalesce(sum(amount), 0) into paid_total
  from public.finance_organizer_business_account_payments
  where account_id = new.account_id and user_id = new.user_id and workspace_id = new.workspace_id and id <> new.id;
  if paid_total + new.amount > account_amount then raise exception 'ORGANIZER_PAYMENT_EXCEEDS_REMAINING'; end if;
  return new;
end;
$$;
create trigger finance_organizer_validate_business_account_payment
before insert or update of amount,account_id,user_id,workspace_id
on public.finance_organizer_business_account_payments
for each row execute function public.finance_organizer_validate_business_account_payment();
