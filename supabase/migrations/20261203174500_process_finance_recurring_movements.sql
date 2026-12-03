alter table public.finance_recurring_rules
  add column if not exists account_id uuid references public.financial_accounts(id) on delete set null;

alter table public.movements
  add column if not exists recurring_rule_id uuid references public.finance_recurring_rules(id) on delete set null,
  add column if not exists recurring_period_date date,
  add column if not exists is_automatic boolean not null default false,
  add column if not exists voided_at timestamptz;

create unique index if not exists movements_recurring_rule_period_uidx
  on public.movements (recurring_rule_id, recurring_period_date)
  where recurring_rule_id is not null and recurring_period_date is not null;

create index if not exists movements_user_automatic_idx
  on public.movements (user_id, is_automatic, movement_date desc);

create or replace function public.advance_finance_recurring_date(
  p_current_date date,
  p_start_date date,
  p_frequency text
) returns date
language plpgsql
immutable
set search_path = public, pg_temp
as $function$
declare
  next_month date;
  last_day date;
begin
  if p_frequency = 'weekly' then return p_current_date + 7; end if;
  if p_frequency = 'biweekly' then return p_current_date + 14; end if;
  if p_frequency = 'monthly' then
    next_month := date_trunc('month', p_current_date + interval '1 month')::date;
    last_day := (next_month + interval '1 month - 1 day')::date;
    return next_month + (least(extract(day from p_start_date)::integer, extract(day from last_day)::integer) - 1);
  end if;
  if p_frequency = 'yearly' then return (p_current_date + interval '1 year')::date; end if;
  raise exception 'Unsupported recurring frequency: %', p_frequency;
end;
$function$;

create or replace function public.skip_missed_finance_recurring_dates_on_resume()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  today_argentina date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  candidate date;
  iterations integer := 0;
begin
  if new.is_active and not old.is_active and new.next_due_date <= today_argentina then
    candidate := new.next_due_date;
    while candidate <= today_argentina and iterations < 500 loop
      candidate := public.advance_finance_recurring_date(candidate, new.start_date, new.frequency);
      iterations := iterations + 1;
    end loop;
    new.next_due_date := candidate;
  end if;
  return new;
end;
$function$;

drop trigger if exists finance_recurring_rules_skip_missed_on_resume on public.finance_recurring_rules;
create trigger finance_recurring_rules_skip_missed_on_resume
before update of is_active on public.finance_recurring_rules
for each row execute function public.skip_missed_finance_recurring_dates_on_resume();

create or replace function public.process_finance_recurring_movements()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  rule_row public.finance_recurring_rules%rowtype;
  run_date date;
  next_date date;
  today_argentina date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  created_count integer := 0;
  inserted_count integer := 0;
  iteration_count integer := 0;
  valid_account_id uuid;
begin
  update public.finance_recurring_rules
  set is_active = false, updated_at = now()
  where is_active = true and end_date is not null and next_due_date > end_date;

  for rule_row in
    select r.*
    from public.finance_recurring_rules r
    where r.is_active = true
      and r.next_due_date <= today_argentina
      and (r.end_date is null or r.next_due_date <= r.end_date)
    order by r.next_due_date, r.id
    for update skip locked
  loop
    run_date := rule_row.next_due_date;
    iteration_count := 0;

    while run_date <= today_argentina and iteration_count < 500 loop
      iteration_count := iteration_count + 1;

      if rule_row.end_date is not null and run_date > rule_row.end_date then
        update public.finance_recurring_rules set is_active = false, updated_at = now() where id = rule_row.id;
        exit;
      end if;

      valid_account_id := null;
      if rule_row.account_id is not null then
        select a.id into valid_account_id
        from public.financial_accounts a
        where a.id = rule_row.account_id and a.user_id = rule_row.user_id
          and a.currency = rule_row.currency and a.is_archived = false;
      end if;

      insert into public.movements (
        user_id, description, type, amount, currency, category, movement_date,
        account_id, recurring_rule_id, recurring_period_date, is_automatic
      ) values (
        rule_row.user_id, rule_row.title, rule_row.event_type, rule_row.amount,
        rule_row.currency, rule_row.category, run_date, valid_account_id,
        rule_row.id, run_date, true
      )
      on conflict (recurring_rule_id, recurring_period_date)
        where recurring_rule_id is not null and recurring_period_date is not null
      do nothing;

      get diagnostics inserted_count = row_count;
      created_count := created_count + inserted_count;

      next_date := public.advance_finance_recurring_date(run_date, rule_row.start_date, rule_row.frequency);
      update public.finance_recurring_rules
      set next_due_date = next_date,
          is_active = case when end_date is not null and next_date > end_date then false else is_active end,
          updated_at = now()
      where id = rule_row.id;

      if rule_row.end_date is not null and next_date > rule_row.end_date then exit; end if;
      run_date := next_date;
    end loop;
  end loop;

  return created_count;
end;
$function$;

revoke all on function public.process_finance_recurring_movements() from public, anon, authenticated;
grant execute on function public.process_finance_recurring_movements() to service_role;
grant execute on function public.advance_finance_recurring_date(date, date, text) to authenticated, service_role;
