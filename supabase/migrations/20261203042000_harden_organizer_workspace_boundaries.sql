alter table public.finance_organizer_clients
  add constraint finance_organizer_clients_id_user_workspace_unique
  unique (id, user_id, workspace_id);

alter table public.finance_organizer_recurring_rules
  add constraint finance_organizer_recurring_id_user_workspace_unique
  unique (id, user_id, workspace_id);

alter table public.movements
  add constraint movements_id_user_workspace_unique
  unique (id, user_id, workspace_id);

alter table public.finance_organizer_projects
  add constraint finance_organizer_projects_client_workspace_fk
  foreign key (client_id, user_id, workspace_id)
  references public.finance_organizer_clients (id, user_id, workspace_id)
  on delete set null (client_id);

alter table public.finance_organizer_calendar_events
  add constraint finance_organizer_calendar_movement_workspace_fk
  foreign key (linked_movement_id, user_id, workspace_id)
  references public.movements (id, user_id, workspace_id)
  on delete set null (linked_movement_id);

alter table public.finance_organizer_calendar_events
  add constraint finance_organizer_calendar_recurrence_workspace_fk
  foreign key (recurrence_rule_id, user_id, workspace_id)
  references public.finance_organizer_recurring_rules (id, user_id, workspace_id)
  on delete set null (recurrence_rule_id);

create or replace function public.finance_organizer_validate_movement_workspace()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  target_workspace_type text;
begin
  select workspace_type into target_workspace_type
  from public.finance_organizer_workspaces
  where id = new.workspace_id and user_id = new.user_id;

  if target_workspace_type is null then
    raise exception 'ORGANIZER_WORKSPACE_NOT_FOUND';
  end if;

  if target_workspace_type = 'business' and new.account_id is not null then
    raise exception 'ORGANIZER_BUSINESS_ACCOUNT_NOT_SUPPORTED';
  end if;

  return new;
end;
$$;

revoke all on function public.finance_organizer_validate_movement_workspace() from public, anon, authenticated;

create trigger movements_validate_workspace_account
  before insert or update of workspace_id, account_id on public.movements
  for each row execute function public.finance_organizer_validate_movement_workspace();

create or replace function public.finance_organizer_enforce_free_limits()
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
  matching_budget_count integer := 0;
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

  if tg_table_name = 'finance_organizer_workspaces' then
    if new.workspace_type = 'business' then
      select count(*) into current_count
      from public.finance_organizer_workspaces
      where user_id = new.user_id and workspace_type = 'business';
      if current_count >= 1 then
        raise exception 'ORGANIZER_FREE_LIMIT: business_workspaces';
      end if;
    end if;
  elsif tg_table_name = 'finance_organizer_clients' then
    select count(*) into current_count
    from public.finance_organizer_clients
    where user_id = new.user_id and workspace_id = new.workspace_id and status = 'active' and id <> new.id;
    if current_count >= 5 and new.status = 'active' then
      raise exception 'ORGANIZER_FREE_LIMIT: active_clients';
    end if;
  elsif tg_table_name = 'finance_organizer_projects' then
    select count(*) into current_count
    from public.finance_organizer_projects
    where user_id = new.user_id and workspace_id = new.workspace_id and status = 'active' and id <> new.id;
    if current_count >= 3 and new.status = 'active' then
      raise exception 'ORGANIZER_FREE_LIMIT: active_projects';
    end if;
  elsif tg_table_name = 'finance_organizer_budgets' then
    select count(*) into matching_budget_count
    from public.finance_organizer_budgets
    where user_id = new.user_id and workspace_id = new.workspace_id
      and month_start = new.month_start and category = new.category and currency = new.currency;
    if matching_budget_count = 0 then
      select count(*) into current_count
      from public.finance_organizer_budgets
      where user_id = new.user_id and workspace_id = new.workspace_id and month_start = new.month_start;
      if current_count >= 3 then
        raise exception 'ORGANIZER_FREE_LIMIT: monthly_budgets';
      end if;
    end if;
  elsif tg_table_name = 'finance_organizer_recurring_rules' then
    select count(*) into current_count
    from public.finance_organizer_recurring_rules
    where user_id = new.user_id and workspace_id = new.workspace_id and is_active = true and id <> new.id;
    if current_count >= 3 and new.is_active then
      raise exception 'ORGANIZER_FREE_LIMIT: active_recurring_rules';
    end if;
  end if;

  return new;
end;
$$;
